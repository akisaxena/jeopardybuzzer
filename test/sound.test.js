const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jeopardy-sound-'));
const sound = require('../server/sound');
const played = [];
let music = false;
let finishReset = null;
sound.play = (name, onEnd) => { played.push(name); if (name === 'reset') finishReset = onEnd; };
sound.startWaitingMusic = () => { music = true; };
sound.stopWaitingMusic = () => { music = false; };
const state = require('../server/state');

function act(fn) { fn(); state.syncWaitingMusic(); }

beforeEach(() => {
  played.length = 0;
  music = false;
  finishReset = null;
  state.setSoundMuted(false);
  state.loadGame('movie-night');
  state.setupTeams([{ name: 'Red' }, { name: 'Blue' }]);
});

test('waiting music follows open buzzers, buzzes, resets and reveal', () => {
  const [red, blue] = state.getState().teams;
  act(() => state.selectQuestion(0, 0));
  assert.equal(music, false, 'silent while the host reads the clue');
  act(() => state.openBuzzers());
  assert.equal(music, true);
  act(() => state.buzz(red.id));
  assert.equal(music, false);
  assert.deepEqual(played, ['buzz']);
  act(() => state.markWrong(red.id));
  assert.equal(music, false, 'waits for the reset sound to finish');
  assert.deepEqual(played, ['buzz', 'reset']);
  finishReset();
  assert.equal(music, true, 'resumes because Blue can still try');
  act(() => state.buzz(blue.id));
  act(() => state.markWrong(blue.id));
  finishReset();
  assert.equal(music, false, 'every team has tried');
  act(() => state.revealAnswer());
  assert.equal(music, false);
});

test('mute stops the music and silences the reset sound; undo re-syncs', () => {
  const [red] = state.getState().teams;
  act(() => state.selectQuestion(0, 0));
  act(() => state.openBuzzers());
  act(() => state.setSoundMuted(true));
  assert.equal(music, false);
  act(() => state.buzz(red.id));
  act(() => state.resetBuzzer());
  assert.equal(played.includes('reset'), false);
  act(() => state.setSoundMuted(false));
  assert.equal(music, true);
  act(() => state.revealAnswer());
  assert.equal(music, false);
  act(() => state.undo());
  assert.equal(state.getState().phase, 'question');
  assert.equal(music, true, 'undoing a reveal brings the music back');
});
