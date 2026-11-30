const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'jeopardy-progress-'));
process.env.STATE_DIR = temp;
require('../server/sound').play = () => {};
const state = require('../server/state');
const progressStore = require('../server/progressStore');

const DAY = 24 * 60 * 60 * 1000;
const isso = 'isso-grade7-01';

beforeEach(() => {
  fs.rmSync(path.join(temp, 'progress.json'), { force: true });
  state.loadGame(isso);
  state.setupTeams([{ name: 'Arya' }, { name: 'Dad' }]);
});

function play(c, q, ruling) {
  const [arya, dad] = state.getState().teams;
  state.selectQuestion(c, q);
  if (ruling === 'right') state.markCorrect(arya.id);
  if (ruling === 'wrong') state.markWrong(arya.id);
  if (ruling === 'dad') state.markCorrect(dad.id);
  if (ruling === 'guess') { state.flagForReview(); state.markCorrect(arya.id); }
  state.revealAnswer();
  state.closeQuestion();
  progressStore.record(state.getState());
}

test('rulings are recorded by team name, and undo/cancel correct the record', () => {
  const [arya] = state.getState().teams;
  state.selectQuestion(0, 0);
  state.markWrong(arya.id);
  assert.deepEqual(state.getState().outcomes['0:0'].wrong, ['Arya']);
  state.undo();
  assert.equal(state.getState().outcomes['0:0'], undefined);
  state.markCorrect(arya.id);
  assert.equal(state.getState().outcomes['0:0'].correct, 'Arya');
  assert.equal(state.getState().outcomes['0:0'].done, true);
  state.cancelQuestion();
  assert.equal(state.getState().outcomes['0:0'], undefined);
  progressStore.record(state.getState());
  assert.deepEqual(progressStore.load().sessions, {});
});

test('flagging toggles, is undoable, and needs a selected clue', () => {
  assert.throws(() => state.flagForReview(), /Select a clue/);
  state.selectQuestion(1, 0);
  state.flagForReview();
  assert.equal(state.getState().outcomes['1:0'].flagged, true);
  state.flagForReview();
  assert.equal(state.getState().outcomes['1:0'].flagged, false);
  state.undo();
  assert.equal(state.getState().outcomes['1:0'].flagged, true);
});

test('summary classifies misses, guesses and mastery, and schedules reviews', () => {
  play(0, 0, 'right');   // solid
  play(0, 1, 'wrong');   // miss
  play(0, 2, 'guess');   // shaky (flagged guess)
  play(0, 3, 'dad');     // says nothing about Arya
  play(0, 4, 'none');    // nobody knew: a miss for Arya
  let board = progressStore.summary({ learner: 'Arya' }).boards[0];
  assert.equal(board.attempted, 4);
  assert.deepEqual([board.solid, board.shaky, board.miss], [1, 1, 2]);
  assert.deepEqual(board.review.map((r) => r.key), ['0:1', '0:4', '0:2']);
  assert.equal(board.dueNow, 0);
  const later = progressStore.summary({ learner: 'Arya', now: Date.now() + 3 * DAY }).boards[0];
  assert.equal(later.dueNow, 2, 'misses fall due after 2 days, guesses after 7');

  // A review round plays only the review clues and records into the same history.
  state.loadGame(isso, { onlyCells: progressStore.reviewKeys(isso, 'Arya') });
  state.setupTeams([{ name: 'Arya' }]);
  const open = state.getState().board.flatMap((col, c) => col.map((cell, q) => cell === 'unanswered' ? `${c}:${q}` : null)).filter(Boolean);
  assert.deepEqual(open.sort(), ['0:1', '0:2', '0:4']);
  assert.equal(state.getState().mode, 'review');
  const dd = state.getState().dailyDouble;
  assert.ok(open.includes(`${dd.categoryIdx}:${dd.questionIdx}`));
  play(0, 1, 'right');
  board = progressStore.summary({ learner: 'Arya' }).boards[0];
  assert.equal(board.review.find((r) => r.key === '0:1').status, 'shaky', 'one right answer after a miss is still shaky');
  assert.deepEqual(board.review.find((r) => r.key === '0:1').history, ['wrong', 'correct']);

  state.loadGame(isso, { onlyCells: ['0:1'] });
  state.setupTeams([{ name: 'Arya' }]);
  play(0, 1, 'right');
  board = progressStore.summary({ learner: 'Arya' }).boards[0];
  assert.equal(board.review.some((r) => r.key === '0:1'), false, 'two right in a row after a miss is mastered');
  assert.equal(board.sessions, 3);
});

test('learners default to the most frequent team and empty review rounds are refused', () => {
  play(0, 0, 'right');
  const summary = progressStore.summary();
  assert.ok(['Arya', 'Dad'].includes(summary.learner));
  assert.deepEqual(summary.learners.sort(), ['Arya', 'Dad']);
  assert.throws(() => state.loadGame(isso, { onlyCells: [] }), /No clues/);
  assert.throws(() => state.loadGame(isso, { onlyCells: ['99:99'] }), /No clues/);
});

test('the ISSO plan file references only real boards', () => {
  const plan = progressStore.plans().find((p) => p.id === 'isso-grade7');
  assert.ok(plan);
  const games = new Set(require('../server/gameStore').listGames().map((g) => g.id));
  const steps = plan.weeks.flatMap((w) => w.steps.map((s) => (typeof s === 'string' ? s : s.game)));
  steps.forEach((id) => assert.ok(games.has(id), id));
  const firstPlays = steps.filter((id, i) => steps.indexOf(id) === i);
  assert.equal(firstPlays.length, 21);
});
