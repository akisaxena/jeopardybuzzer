const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jeopardy-library-'));
process.env.GAMES_DIR = root;
const store = require('../server/gameStore');
const game = {
  id: 'ai-internal-id',
  name: 'Generated game',
  categories: [{ name: 'Category', questions: [
    { value: 100, question: 'Question', answer: 'Answer', image: null }
  ] }]
};

function put(relative, data = game) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  return file;
}

beforeEach(() => {
  fs.readdirSync(root).forEach(entry => fs.rmSync(path.join(root, entry), { recursive: true, force: true }));
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('discovers editor folders, arbitrary folder names, standalone JSON and nested collections', () => {
  const paths = [
    'legacy-game/game.json', 'AI_Games/game.json', 'Science Night/game.json',
    'Quiz.JSON', 'Study Packs/हिन्दी/game.json', 'other-folder/questions.json'
  ];
  paths.forEach(relative => put(relative));
  put('.hidden.json');
  put('images/metadata.json', {});
  put('.gitkeep', '');
  put('readme.txt', 'not a game');
  const library = store.scanGames();
  assert.deepEqual(library.games.map(game => game.source).sort(), paths.sort());
  assert.deepEqual(library.issues, []);
  assert.equal(new Set(library.games.map(game => game.id)).size, paths.length);
  assert.equal(library.games.find(game => game.source === 'legacy-game/game.json').id, 'legacy-game');
  for (const listed of library.games) assert.equal(store.readGame(listed.id).id, listed.id);
});

test('malformed and incompatible JSON are reported without hiding valid games', () => {
  put('valid/game.json');
  put('broken.json', '{"categories":');
  put('notes.json', { note: 'Not a game' });
  put('unsupported.json', { ...game, categories: [{ name: 'Category', questions: [] }] });
  const library = store.scanGames();
  assert.equal(library.games.length, 1);
  assert.deepEqual(library.issues.map(issue => issue.path).sort(), ['broken.json', 'notes.json', 'unsupported.json']);
  assert.ok(library.issues.every(issue => typeof issue.message === 'string' && issue.message.length));
  assert.equal(library.directory, root);
});

test('missing or duplicated internal IDs do not affect discovery or selection', () => {
  put('one/game.json');
  put('two/game.json');
  const noId = { ...game };
  delete noId.id;
  put('no id.json', noId);
  const games = store.listGames();
  assert.equal(games.length, 3);
  assert.equal(new Set(games.map(game => game.id)).size, 3);
  assert.ok(games.every(game => game.id !== 'ai-internal-id'));
});

test('title or filename supplies missing display name; BOM files load', () => {
  put('title.json', { ...game, name: undefined, title: 'Title from generator' });
  put('Filename Game.json', { ...game, name: undefined });
  put('folder-name/game.json', '\uFEFF' + JSON.stringify({ ...game, name: undefined }));
  const names = store.listGames().map(game => game.name).sort();
  assert.deepEqual(names, ['Filename Game', 'Title from generator', 'folder-name']);
});

test('editing saves to the original JSON location, with no extra folders created', () => {
  for (const relative of ['Flat Quiz.json', 'My Folder/game.json', 'nested/collection/quiz.json']) {
    const file = put(relative);
    const listed = store.scanGames().games.find(game => game.source === relative);
    const edited = store.readGame(listed.id);
    edited.categories[0].questions[0].value = 500;
    store.writeGame(listed.id, edited);
    assert.equal(JSON.parse(fs.readFileSync(file)).categories[0].questions[0].value, 500);
    assert.equal(store.readGame(listed.id).id, listed.id);
  }
  assert.equal(store.listGames().length, 3);
});

test('image upload and export use each source file’s directory', () => {
  const data = { ...game, categories: [{ name: 'Images', questions: [
    { value: 100, question: 'Picture?', answer: 'Yes', image: 'images/photo.png' }
  ] }] };
  put('nested/Picture Quiz.json', data);
  const id = store.listGames()[0].id;
  store.saveImage(id, 'photo.png', Buffer.from('image bytes'));
  assert.equal(fs.readFileSync(path.join(root, 'nested/images/photo.png'), 'utf8'), 'image bytes');
  assert.equal(store.exportGame(id).images['images/photo.png'], Buffer.from('image bytes').toString('base64'));
});

test('refresh discovers new files without a restart and never rewrites source files while scanning', () => {
  assert.equal(store.listGames().length, 0);
  const file = put('new.json');
  const original = fs.readFileSync(file, 'utf8');
  assert.equal(store.listGames().length, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  fs.unlinkSync(file);
  assert.equal(store.listGames().length, 0);
});

test('location IDs cannot escape the games directory', () => {
  for (const relative of ['../secret.json', '/tmp/secret.json', 'folder/../../secret.json', 'folder\\secret.json', '.hidden/game.json']) {
    const id = '~source~' + Buffer.from(relative).toString('base64url');
    assert.throws(() => store.readGame(id), /Invalid game ID/);
  }
  assert.throws(() => store.readGame('../secret'), /Invalid game ID/);
  assert.throws(() => store.readGame('~source~garbage'), /Invalid game ID/);
});

test('sorts games in natural number order, not string order', () => {
  ['Board 10', 'Board 2', 'Board 1', 'board 11', 'Another'].forEach((name, i) => put(`g${i}.json`, { ...game, name }));
  assert.deepEqual(store.scanGames().games.map(g => g.name), ['Another', 'Board 1', 'Board 2', 'Board 10', 'board 11']);
});
