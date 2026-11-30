const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { JSDOM, VirtualConsole } = require('jsdom');
const WebSocket = require('ws');

async function waitFor(predicate, label) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out: ${label}`);
}

test('home game workflow across host, TV, two phones, editor and saved sessions', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'jeopardy-test-'));
  process.env.GAMES_DIR = path.join(temp, 'games');
  process.env.STATE_DIR = path.join(temp, 'state');
  process.env.SOUNDS_DIR = path.join(temp, 'no-sounds'); // keep test runs silent
  process.env.PORT = '0';
  const { server } = require('../server/index');
  const state = require('../server/state');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const windows = [];
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => { socket.removeAllListeners(); socket.terminate(); });
    windows.forEach(window => window.close());
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  });
  async function api(url, method = 'GET', data) {
    const response = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    const result = await response.json();
    assert.ok(response.ok, JSON.stringify(result));
    return result;
  }
  const errors = [];
  async function page(route, storedTeam) {
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', error => errors.push(error.message));
    const dom = await JSDOM.fromURL(base + route, {
      resources: 'usable', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window) {
        window.testSockets = [];
        window.fetch = (url, options) => fetch(new URL(url, base), options);
        window.WebSocket = class extends WebSocket {
          constructor(url) { super(url); sockets.push(this); window.testSockets.push(this); }
        };
        window.confirm = () => true;
        window.alert = message => errors.push(`Unexpected alert: ${message}`);
        if (storedTeam) window.localStorage.setItem('jeopardy-team', storedTeam);
      }
    });
    windows.push(dom.window);
    await new Promise(resolve => dom.window.addEventListener('load', resolve));
    return dom.window;
  }
  function click(window, selector) {
    const button = window.document.querySelector(selector);
    assert.ok(button, `Missing ${selector}`);
    assert.equal(button.disabled, false, `Disabled ${selector}`);
    button.click();
  }

  assert.match(await (await fetch(base)).text(), /No bulbs needed/);
  assert.ok(Array.isArray(await api('/api/bulbs')));
  const game = await api('/api/games', 'POST', { name: 'Study <night>', categoryCount: 1, questionCount: 1 });
  fs.writeFileSync(path.join(process.env.GAMES_DIR, '.gitkeep'), '');
  fs.writeFileSync(path.join(process.env.GAMES_DIR, '.DS_Store'), '');
  fs.writeFileSync(path.join(process.env.GAMES_DIR, 'not-a-directory'), '');
  fs.mkdirSync(path.join(process.env.GAMES_DIR, '.notes'));
  fs.mkdirSync(path.join(process.env.GAMES_DIR, 'empty-folder'));
  assert.deepEqual((await api('/api/games')).map(game => game.id), [game.id]);
  game.categories[0].name = 'Science & "math"';
  game.categories[0].questions[0].question = 'Is 2 < 3?';
  game.categories[0].questions[0].answer = 'Yes & yes';
  await api(`/api/games/${game.id}`, 'PUT', game);

  const host = await page('/host/');
  await waitFor(() => host.document.querySelector('.game-card'), 'game list');
  click(host, '.game-card');
  await waitFor(() => state.getState().gameId === game.id, 'load game');
  await waitFor(() => !host.document.getElementById('add-team-btn').disabled, 'setup ready');
  click(host, '#start-game-btn');
  await waitFor(() => state.getState().teams.length === 2, 'teams created');
  state.setSoundMuted(true);
  const [first, second] = state.getState().teams;
  const phone = await page('/buzz/');
  const phone2 = await page('/buzz/');
  await waitFor(() => phone.document.querySelector('.team-pick') && phone2.document.querySelector('.team-pick'), 'team pickers');
  click(phone, '.team-pick');
  click(phone2, `.team-pick[data-team="${second.id}"]`);
  await waitFor(() => phone.document.getElementById('buzz-btn'), 'buzzer');
  assert.match(phone.document.body.textContent, /Your score: 0/);

  click(host, '#settings-btn');
  host.document.querySelector('.team-name').value = 'Renamed <team> & friends';
  click(host, '#start-game-btn');
  await waitFor(() => phone.document.querySelector('h1')?.textContent === 'Renamed <team> & friends', 'live rename');
  assert.equal(state.getState().teams[0].id, first.id);
  assert.equal(phone.document.querySelector('h1').children.length, 0);

  const board = await page('/board/');
  await waitFor(() => board.document.querySelector('.cell'), 'TV board');
  assert.match(board.document.body.textContent, /Science & "math"/);
  click(host, '.cell');
  await waitFor(() => phone.document.body.textContent.includes('Daily Double'), 'Daily Double discovered');
  assert.equal(phone.document.getElementById('buzz-btn').disabled, true);
  assert.match(board.document.body.textContent, /DOUBLE POINTS/);
  click(host, '#open-buzzers-btn');
  await waitFor(() => !phone.document.getElementById('buzz-btn').disabled, 'buzzers open');
  click(phone, '#buzz-btn');
  await waitFor(() => state.getState().buzzWinner === first.id, 'winning buzz');
  await waitFor(() => phone2.document.body.textContent.includes('is answering'), 'losing phone feedback');
  click(host, `.correct-btn[data-team="${first.id}"]`);
  await waitFor(() => phone.document.body.textContent.includes('Your score: 200'), 'double score on phone');
  assert.match(phone2.document.body.textContent, /Renamed <team> & friends: 200/);
  assert.equal(host.document.querySelector('.correct-btn').disabled, true);
  click(host, '#undo-btn');
  await waitFor(() => phone.document.body.textContent.includes('Your score: 0'), 'undo score');
  click(host, `.wrong-btn[data-team="${first.id}"]`);
  await waitFor(() => phone.document.body.textContent.includes('Your score: -200'), 'negative double score');
  assert.equal(phone.document.getElementById('buzz-btn').disabled, true);
  click(host, '#cancel-question-btn');
  await waitFor(() => state.getState().currentQuestion === null, 'cancel clue');
  assert.equal(state.getState().teams[0].score, 0);
  assert.equal(state.getState().board[0][0], 'unanswered');

  click(phone, '#change-team');
  click(phone, `.team-pick[data-team="${second.id}"]`);
  assert.equal(phone.document.querySelector('h1').textContent, 'Team 2');
  const stored = phone.localStorage.getItem('jeopardy-team');
  const refreshed = await page('/buzz/', stored);
  await waitFor(() => refreshed.document.querySelector('h1')?.textContent === 'Team 2', 'refresh retains team');
  phone.testSockets[0].terminate();
  await waitFor(() => phone.testSockets.length === 2 && phone.testSockets[1].readyState === WebSocket.OPEN, 'phone reconnect');
  assert.equal(phone.document.querySelector('h1').textContent, 'Team 2');
  click(host, '.cell');
  await waitFor(() => state.getState().phase === 'question', 'second selection');
  click(host, `.correct-btn[data-team="${second.id}"]`);
  await waitFor(() => state.getState().phase === 'answer', 'answer again');
  click(host, '#close-question-btn');
  await waitFor(() => board.document.body.textContent.includes('Game complete!'), 'completion screen');
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.STATE_DIR, `${game.id}.json`)));
  assert.equal(saved.teams[1].score, 200);
  assert.equal(saved.board[0][0], 'answered');
  assert.deepEqual(saved.dailyDouble, state.getState().dailyDouble);
  assert.equal((await api('/api/games'))[0].hasSavedSession, true);

  const hostSocket = new WebSocket(base.replace('http', 'ws') + '/ws?role=host');
  sockets.push(hostSocket);
  await once(hostSocket, 'open');
  hostSocket.send(JSON.stringify({ type: 'load_game', gameId: game.id }));
  await waitFor(() => state.getState().teams.length === 0, 'new session');
  await waitFor(() => phone.document.querySelector('#player-name'), 'new session clears phone selection');
  hostSocket.send(JSON.stringify({ type: 'resume_session', gameId: game.id }));
  // Start-fresh intentionally replaced the previous save. Restore the snapshot to
  // exercise persisted resume separately from destructive start-fresh behavior.
  require('../server/sessionStore').save(game.id, saved);
  hostSocket.send(JSON.stringify({ type: 'resume_session', gameId: game.id }));
  await waitFor(() => state.getState().teams[1]?.score === 200, 'disk resume');
  assert.equal(state.getState().sessionId, saved.sessionId);

  const editor = await page('/editor/');
  await waitFor(() => editor.document.querySelector('.game-item'), 'editor game list');
  const editorFetch = editor.fetch;
  editor.fetch = (url, options) => url === '/api/game-library' ?
    Promise.resolve({ ok: false, json: async () => ({ error: 'Simulated game list failure' }) }) : editorFetch(url, options);
  await editor.loadGamesList();
  assert.equal(editor.document.getElementById('save-status').textContent,
    'Could not load games: Simulated game list failure');
  editor.fetch = editorFetch;
  await editor.loadGamesList();
  click(editor, '.game-item');
  await waitFor(() => editor.document.querySelector('.cell'), 'editor grid');
  click(editor, '.cell');
  editor.document.getElementById('q-text').value = 'Updated <clue>';
  editor.document.getElementById('q-text').dispatchEvent(new editor.Event('input', { bubbles: true }));
  editor.document.getElementById('q-value').value = '350';
  const realFetch = editor.fetch;
  editor.fetch = (url, options) => options?.method === 'PUT' ?
    Promise.resolve({ ok: false, json: async () => ({ error: 'Simulated save failure' }) }) : realFetch(url, options);
  click(editor, '#save-question-btn');
  await waitFor(() => editor.document.getElementById('save-status').textContent.includes('Simulated save failure'), 'editor save failure feedback');
  assert.equal(editor.document.getElementById('save-question-btn').disabled, false);
  assert.equal(editor.document.getElementById('q-text').value, 'Updated <clue>');
  assert.equal((await api(`/api/games/${game.id}`)).categories[0].questions[0].value, 100);
  editor.fetch = realFetch;
  click(editor, '#save-question-btn');
  await waitFor(() => editor.document.getElementById('save-status').textContent.startsWith('Saved'), 'editor saves');
  const edited = await api(`/api/games/${game.id}`);
  assert.equal(edited.categories[0].questions[0].question, 'Updated <clue>');
  assert.equal(edited.categories[0].questions[0].value, 350);
  click(editor, '#duplicate-game');
  await waitFor(async () => (await api('/api/games')).length === 2, 'duplicate game');

  // Portable exports carry both question and answer image bytes.
  const bytes = 'aGVsbG8=';
  const bundle = { format: 'home-jeopardy-v1', game: edited,
    images: { 'images/test.png': bytes } };
  bundle.game.categories[0].questions[0].image = 'images/test.png';
  bundle.game.categories[0].questions[0].answerImage = 'images/test.png';
  const imported = await api('/api/games/import', 'POST', bundle);
  const exported = await api(`/api/games/${imported.id}/export`);
  assert.deepEqual(exported.images, bundle.images);
  assert.equal(exported.game.categories[0].questions[0].answerImage, 'images/test.png');
  assert.equal((await fetch(`${base}/api/games/${imported.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'broken' })
  })).status, 400);
  assert.equal((await api(`/api/games/${imported.id}`)).name, imported.name);

  const playerSocket = new WebSocket(base.replace('http', 'ws') + '/ws?role=player');
  sockets.push(playerSocket);
  const messages = [];
  playerSocket.on('message', raw => messages.push(JSON.parse(raw)));
  await waitFor(() => messages.length, 'initial player snapshot');
  assert.equal(messages[0].state.dailyDouble, undefined);
  assert.equal(messages[0].state.history, undefined);
  playerSocket.send(JSON.stringify({ type: 'adjust_score', teamId: second.id, delta: 500 }));
  await waitFor(() => messages.some(message => message.type === 'action_error'), 'player controls rejected');
  assert.equal(state.getState().teams[1].score, 200);
  messages.length = 0;
  playerSocket.send(JSON.stringify({ type: 'buzz', teamId: second.id, sessionId: 'obsolete-session' }));
  await waitFor(() => messages.some(message => message.message?.includes('game changed')), 'stale session rejected');
  playerSocket.send('not-json');
  assert.equal((await api('/api/games')).length, 3);

  const generated = JSON.parse(JSON.stringify(edited));
  generated.id = game.id; // Deliberately stale/duplicated generator metadata.
  generated.name = 'AI-generated science';
  const source = 'AI Packs/Science & More/game.json';
  const directory = path.join(process.env.GAMES_DIR, 'AI Packs/Science & More');
  fs.mkdirSync(path.join(directory, 'images'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'game.json'), JSON.stringify(generated));
  fs.writeFileSync(path.join(directory, 'images/test.png'), Buffer.from(bytes, 'base64'));
  fs.writeFileSync(path.join(process.env.GAMES_DIR, 'Loose Quiz.json'), JSON.stringify({ ...generated, name: 'Loose quiz' }));
  fs.writeFileSync(path.join(process.env.GAMES_DIR, 'broken.json'), '{');
  click(editor, '#refresh-games');
  await waitFor(() => editor.document.querySelectorAll('.game-item').length === 5, 'new files discovered by editor refresh');
  assert.match(editor.document.getElementById('library-status').textContent, /5 games/);
  assert.match(editor.document.getElementById('library-issues').textContent, /broken.json/);
  click(host, '#settings-btn');
  click(host, '#refresh-games');
  await waitFor(() => host.document.querySelectorAll('.game-card').length === 5, 'host discovers generated files');
  assert.match(host.document.getElementById('library-issues').textContent, /broken.json/);
  const library = await api('/api/game-library');
  const generatedEntry = library.games.find(entry => entry.source === source);
  assert.ok(generatedEntry);
  assert.notEqual(generatedEntry.id, game.id);
  const imageResponse = await fetch(`${base}/games/${generatedEntry.id}/images/test.png`);
  assert.equal(imageResponse.status, 200);
  assert.equal(await imageResponse.text(), 'hello');
  const generatedButton = [...editor.document.querySelectorAll('.game-item')]
    .find(button => button.dataset.id === generatedEntry.id);
  generatedButton.click();
  await waitFor(() => editor.eval('currentGame && currentGame.id') === generatedEntry.id, 'generated game opens');
  click(editor, '.cell');
  editor.document.getElementById('q-value').value = '600';
  click(editor, '#save-question-btn');
  await waitFor(() => editor.document.getElementById('question-modal').style.display === 'none', 'generated game saves');
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'game.json'))).categories[0].questions[0].value, 600);
  hostSocket.send(JSON.stringify({ type: 'load_game', gameId: generatedEntry.id }));
  await waitFor(() => state.getState().gameId === generatedEntry.id, 'generated game loads for play');
  assert.equal(state.getState().game.id, generatedEntry.id);
  assert.deepEqual(errors, []);
});
