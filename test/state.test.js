const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const sound = require('../server/sound');
sound.play = () => {};
const state = require('../server/state');
const { redactedState } = require('../server/wsHandlers');

test('existing repository games list ignores .gitkeep and other non-game entries', () => {
  const games = require('../server/gameStore').listGames();
  assert.ok(games.some(game => game.id === 'movie-night'));
  assert.ok(games.some(game => game.id === 'jiya-jale-jeopardy-295'));
});

beforeEach(() => {
  state.loadGame('movie-night');
  state.setupTeams([{ name: 'Red' }, { name: 'Blue' }]);
});

test('renaming preserves IDs, scores, members and in-flight buzz references', () => {
  const team = state.getState().teams[0];
  state.adjustScore(team.id, 345);
  state.joinTeam(team.id, 'Alex');
  state.selectQuestion(0, 0);
  state.openBuzzers();
  state.buzz(team.id);
  state.setupTeams(state.getState().teams.map(t => ({ ...t, name: `${t.name} renamed` })));
  assert.equal(state.getState().teams[0].id, team.id);
  assert.equal(state.getState().teams[0].score, 345);
  assert.deepEqual(state.getState().teams[0].members, ['Alex']);
  assert.equal(state.getState().buzzWinner, team.id);
});

test('team validation is atomic and removed IDs cannot claim a buzz', () => {
  const before = JSON.stringify(state.getState().teams);
  assert.throws(() => state.setupTeams([{ name: ' Red ' }, { name: 'red' }]), /unique/);
  assert.throws(() => state.setupTeams([{ name: '   ' }]), /non-blank/);
  assert.throws(() => state.setupTeams([{ id: 'stale', name: 'Red' }]), /changed/);
  assert.equal(JSON.stringify(state.getState().teams), before);
  state.selectQuestion(0, 0);
  state.openBuzzers();
  assert.deepEqual(state.buzz('obsolete'), { accepted: false, reason: 'invalid_team' });
  assert.equal(state.getState().buzzWinner, null);
});

test('exactly one hidden random Daily Double persists through resume', () => {
  const saved = JSON.parse(JSON.stringify(state.getState()));
  const { categoryIdx, questionIdx } = saved.dailyDouble;
  assert.ok(saved.game.categories[categoryIdx].questions[questionIdx]);
  for (const role of ['player', 'board', 'host']) {
    const view = redactedState(role);
    assert.equal(view.dailyDouble, undefined);
    assert.equal(view.history, undefined);
  }
  assert.equal(redactedState('player').game.categories[0].questions[0].answer, null);
  state.restoreState(saved);
  assert.deepEqual(state.getState().dailyDouble, saved.dailyDouble);
  let doubles = 0;
  saved.game.categories.forEach((cat, c) => cat.questions.forEach((q, r) => {
    state.selectQuestion(c, r);
    if (state.getState().currentQuestion.isDailyDouble) doubles++;
    state.closeQuestion();
  }));
  assert.equal(doubles, 1);
});

test('Daily Double scores ±2x, rejects duplicate rulings and supports undo', () => {
  const { categoryIdx, questionIdx } = state.getState().dailyDouble;
  const [red, blue] = state.getState().teams;
  state.selectQuestion(categoryIdx, questionIdx);
  const points = state.getCurrentQuestion().value * 2;
  state.openBuzzers();
  assert.equal(state.buzz(red.id).accepted, true);
  assert.equal(state.buzz(blue.id).reason, 'another_team');
  state.markWrong(red.id);
  assert.equal(red.score, -points);
  assert.throws(() => state.markWrong(red.id), /cannot be scored/);
  assert.equal(state.buzz(red.id).reason, 'already_tried');
  state.markCorrect(blue.id);
  assert.equal(blue.score, points);
  assert.throws(() => state.markCorrect(blue.id), /cannot be scored/);
  state.undo();
  assert.equal(state.getState().phase, 'question');
  assert.equal(state.getState().teams[1].score, 0);
  state.undo();
  assert.equal(state.getState().teams[0].score, 0);
});

test('normal clues score face value and cancellation reverses all clue rulings', () => {
  const dd = state.getState().dailyDouble;
  const cells = state.getState().game.categories.flatMap((cat, c) => cat.questions.map((_, q) => [c, q]));
  const [c, q] = cells.find(([c, q]) => dd.categoryIdx !== c || dd.questionIdx !== q);
  const [red, blue] = state.getState().teams;
  state.selectQuestion(c, q);
  const points = state.getCurrentQuestion().value;
  state.markWrong(red.id);
  state.markCorrect(blue.id);
  assert.equal(red.score, -points);
  assert.equal(blue.score, points);
  state.cancelQuestion();
  assert.deepEqual(state.getState().teams.map(t => t.score), [0, 0]);
  assert.equal(state.getState().board[c][q], 'unanswered');
  assert.equal(state.getState().currentQuestion, null);
  state.undo();
  assert.equal(state.getState().phase, 'answer');
  assert.deepEqual(state.getState().teams.map(t => t.score), [-points, points]);
});

test('manual and automatic opening, valid clue selection, intro and frozen timestamps', () => {
  const red = state.getState().teams[0];
  state.selectQuestion(0, 0);
  assert.equal(state.buzz(red.id).reason, 'not_open');
  state.endIntro();
  assert.equal(state.getState().phase, 'question');
  state.openBuzzers();
  state.buzz(red.id);
  const frozen = state.getState().currentQuestion.frozenAt;
  state.revealAnswer();
  assert.equal(state.getState().currentQuestion.frozenAt, frozen);
  assert.throws(() => state.selectQuestion(1, 0), /Finish/);
  state.closeQuestion();
  assert.throws(() => state.selectQuestion(0, 0), /unused/);
  assert.throws(() => state.selectQuestion(-1, 0), /unused/);
  state.setAutoOpen(true);
  state.selectQuestion(1, 0);
  assert.equal(state.buzz(red.id).accepted, true);
});

test('undo history is bounded and invalid score edits do not change scores', () => {
  const red = state.getState().teams[0];
  assert.throws(() => state.adjustScore(red.id, NaN), /whole-number/);
  assert.throws(() => state.adjustScore(red.id, 1.5), /whole-number/);
  for (let i = 0; i < 40; i++) state.adjustScore(red.id, 1);
  assert.equal(state.getState().history.length, 30);
  state.undo();
  assert.equal(state.getState().teams[0].score, 39);
});
