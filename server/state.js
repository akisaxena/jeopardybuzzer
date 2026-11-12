const wiz = require('./wiz');
const sound = require('./sound');
const { readGame } = require('./gameStore');
const { randomUUID, randomInt } = require('crypto');

let bulbs = [];

function loadBulbs(bulbList) {
  bulbs = bulbList;
}

function getBulb(bulbId) {
  return bulbs.find((b) => b.id === bulbId);
}

function createEmptyState() {
  return {
    gameId: null,
    game: null,
    teams: [],
    board: [],
    phase: 'board',
    introCategoryIdx: 0,
    currentQuestion: null,
    buzzWinner: null,
    answeredBy: [],
    showQr: false,
    sessionId: randomUUID(),
    dailyDouble: null,
    buzzOpen: false,
    autoOpen: false,
    soundMuted: false,
    lastResult: null,
    history: []
  };
}

let state = createEmptyState();

function getState() {
  return state;
}

function loadGame(gameId) {
  const game = readGame(gameId);
  state = createEmptyState();
  state.gameId = gameId;
  state.game = game;
  state.board = game.categories.map((cat) => cat.questions.map(() => 'unanswered'));
  const cells = game.categories.flatMap((cat, categoryIdx) =>
    cat.questions.map((_, questionIdx) => ({ categoryIdx, questionIdx })));
  state.dailyDouble = cells.length ? cells[randomInt(cells.length)] : null;
  return state;
}

function restoreState(savedState) {
  state = { ...createEmptyState(), ...savedState };
  state.history = savedState.history || [];
  state.teams.forEach((team) => {
    const bulb = getBulb(team.bulbId);
    if (bulb) wiz.warmWhite(bulb);
  });
  return state;
}

function isBoardComplete() {
  if (!state.game || !state.board.length) return false;
  return state.board.every((col) => col.every((cell) => cell === 'answered'));
}

function slugifyTeamId(name) {
  return randomUUID();
}

function setupTeams(teamConfigs) {
  if (!Array.isArray(teamConfigs) || !teamConfigs.length) throw new Error('Add at least one team.');
  const previousTeams = state.teams;
  const names = new Set();
  const ids = new Set();
  const teams = teamConfigs.map(({ id, name, bulbId }) => {
    name = typeof name === 'string' ? name.trim() : '';
    if (!name || names.has(name.toLowerCase())) throw new Error('Use unique, non-blank team names.');
    names.add(name.toLowerCase());
    const existing = previousTeams.find((t) => t.id === id);
    if (id && (!existing || ids.has(id))) throw new Error('Team list changed. Reopen settings.');
    if (id) ids.add(id);
    return {
      id: existing ? existing.id : slugifyTeamId(name),
      name,
      members: existing ? existing.members : [],
      score: existing ? existing.score : 0,
      bulbId
    };
  });
  checkpoint('Edit teams');
  state.teams = teams;
  const activeIds = new Set(teams.map((t) => t.id));
  if (!activeIds.has(state.buzzWinner)) resetBuzzer();
  state.answeredBy = state.answeredBy.filter((id) => activeIds.has(id));
  state.teams.forEach((team) => {
    const bulb = getBulb(team.bulbId);
    if (bulb) wiz.warmWhite(bulb);
  });
  return state;
}

function adjustScore(teamId, delta) {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team || !Number.isSafeInteger(delta) || !Number.isSafeInteger(team.score + delta)) {
    throw new Error('Choose a valid team and whole-number score.');
  }
  checkpoint(`${team.name}: ${delta >= 0 ? '+' : ''}${delta}`);
  team.score += delta;
  return state;
}

function joinTeam(teamId, name) {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) throw new Error('Choose an existing team.');
  if (typeof name === 'string' && name.trim() && !team.members.includes(name.trim())) {
    team.members.push(name.trim());
  }
  return state;
}

function testBulb(bulbId) {
  const bulb = getBulb(bulbId);
  if (!bulb) return state;
  wiz.testFlash(bulb);
  setTimeout(() => wiz.warmWhite(bulb), 1000);
  return state;
}

function toggleQr() {
  state.showQr = !state.showQr;
  return state;
}

function startIntro() {
  if (!state.game || state.currentQuestion) return state;
  checkpoint('Start category intro');
  state.phase = 'intro';
  state.introCategoryIdx = 0;
  return state;
}

function nextCategory() {
  if (!state.game || state.phase !== 'intro') return state;
  if (state.introCategoryIdx < state.game.categories.length - 1) {
    state.introCategoryIdx += 1;
  } else {
    state.phase = 'board';
  }
  return state;
}

function endIntro() {
  if (state.phase === 'intro') state.phase = 'board';
  return state;
}

function selectQuestion(categoryIdx, questionIdx) {
  if (!Number.isInteger(categoryIdx) || !Number.isInteger(questionIdx) ||
      state.currentQuestion || state.board[categoryIdx]?.[questionIdx] !== 'unanswered') {
    throw new Error('Finish or cancel the current clue before choosing an unused clue.');
  }
  checkpoint('Select clue');
  state.phase = 'question';
  const isDailyDouble = state.dailyDouble?.categoryIdx === categoryIdx &&
    state.dailyDouble?.questionIdx === questionIdx;
  state.currentQuestion = { categoryIdx, questionIdx, questionStartedAt: Date.now(), isDailyDouble };
  state.buzzOpen = state.autoOpen;
  state.lastResult = null;
  state.buzzWinner = null;
  state.answeredBy = [];
  return state;
}

function getCurrentQuestion() {
  if (!state.currentQuestion) return null;
  const { categoryIdx, questionIdx } = state.currentQuestion;
  return state.game.categories[categoryIdx].questions[questionIdx];
}

function buzz(teamId) {
  if (!state.teams.some((t) => t.id === teamId)) return { accepted: false, reason: 'invalid_team' };
  if (state.phase !== 'question' || !state.buzzOpen) return { accepted: false, reason: 'not_open' };
  if (state.buzzWinner) return { accepted: false, reason: 'another_team' };
  if (state.answeredBy.includes(teamId)) return { accepted: false, reason: 'already_tried' };

  state.buzzWinner = teamId;
  state.currentQuestion.frozenAt = Date.now();
  const team = state.teams.find((t) => t.id === teamId);
  if (team) {
    const bulb = getBulb(team.bulbId);
    if (bulb) wiz.red(bulb);
  }
  if (!state.soundMuted) sound.play('buzz');
  return { accepted: true };
}

function rejectBuzz() {
  // Rejected taps should not interrupt the team currently answering.
}

function markCorrect(teamId) {
  assertCanScore(teamId);
  checkpoint(`Correct: ${state.teams.find((t) => t.id === teamId).name}`);
  const team = state.teams.find((t) => t.id === teamId);
  const question = getCurrentQuestion();
  const points = question.value * (state.currentQuestion.isDailyDouble ? 2 : 1);
  team.score += points;
  state.lastResult = { teamId, delta: points, correct: true };
  revealAnswer();
  return state;
}

function markWrong(teamId) {
  assertCanScore(teamId);
  checkpoint(`Wrong: ${state.teams.find((t) => t.id === teamId).name}`);
  const team = state.teams.find((t) => t.id === teamId);
  const question = getCurrentQuestion();
  const points = question.value * (state.currentQuestion.isDailyDouble ? 2 : 1);
  team.score -= points;
  state.lastResult = { teamId, delta: -points, correct: false };
  state.answeredBy.push(teamId);
  resetBuzzer();
  state.buzzOpen = true;
  // Even once every team has had a wrong attempt, stay on the question —
  // don't auto-close. The host decides when to reveal the answer or move on.
  return state;
}

function markAnswered() {
  if (state.currentQuestion) {
    const { categoryIdx, questionIdx } = state.currentQuestion;
    state.board[categoryIdx][questionIdx] = 'answered';
  }
}

function revealAnswer() {
  if (!state.currentQuestion) return state;
  if (state.phase === 'answer') return state;
  if (!state.lastResult?.correct) checkpoint('Reveal answer');
  markAnswered();
  state.phase = 'answer';
  state.currentQuestion.frozenAt = state.currentQuestion.frozenAt || Date.now();
  state.buzzOpen = false;
  resetBuzzer();
  return state;
}

function closeQuestion() {
  if (!state.currentQuestion) return state;
  checkpoint('Finish clue');
  markAnswered();
  state.phase = 'board';
  state.currentQuestion = null;
  state.buzzOpen = false;
  state.answeredBy = [];
  resetBuzzer();
  return state;
}

function resetBuzzer() {
  state.buzzWinner = null;
  if (state.phase === 'question' && state.currentQuestion) delete state.currentQuestion.frozenAt;
  state.teams.forEach((team) => {
    const bulb = getBulb(team.bulbId);
    if (bulb) wiz.warmWhite(bulb);
  });
  return state;
}

function assertCanScore(teamId) {
  if (state.phase !== 'question' || !state.currentQuestion ||
      !state.teams.some((t) => t.id === teamId) || state.answeredBy.includes(teamId) ||
      (state.buzzWinner && state.buzzWinner !== teamId)) {
    throw new Error('This team cannot be scored on this clue. Use Undo to correct a ruling.');
  }
}

function checkpoint(label) {
  const { history, ...snapshot } = state;
  state.history = [...history.slice(-29), { label, snapshot: JSON.parse(JSON.stringify(snapshot)) }];
}

function undo() {
  const history = state.history;
  const entry = history.pop();
  if (entry) {
    state = { ...entry.snapshot, history };
    resetBuzzer();
  }
  return state;
}

function cancelQuestion() {
  if (!state.currentQuestion) return state;
  const { categoryIdx, questionIdx } = state.currentQuestion;
  const points = getCurrentQuestion().value * (state.currentQuestion.isDailyDouble ? 2 : 1);
  checkpoint('Return clue to board');
  state.teams.forEach((team) => {
    if (state.answeredBy.includes(team.id)) team.score += points;
    if (state.lastResult?.correct && state.lastResult.teamId === team.id) team.score -= points;
  });
  state.board[categoryIdx][questionIdx] = 'unanswered';
  state.phase = 'board';
  state.currentQuestion = null;
  state.lastResult = null;
  state.answeredBy = [];
  state.buzzOpen = false;
  return resetBuzzer();
}

function openBuzzers() {
  if (state.phase !== 'question' || state.buzzWinner) return state;
  state.buzzOpen = true;
  return state;
}

function setAutoOpen(enabled) {
  state.autoOpen = Boolean(enabled);
  return state;
}

function setSoundMuted(muted) {
  state.soundMuted = Boolean(muted);
  return state;
}

function testSound() {
  if (!state.soundMuted) sound.play('buzz');
  return state;
}

module.exports = {
  loadBulbs, getState, loadGame, setupTeams, joinTeam, testBulb,
  startIntro, nextCategory, endIntro, selectQuestion, buzz, rejectBuzz,
  markCorrect, markWrong, revealAnswer, closeQuestion, resetBuzzer, getCurrentQuestion,
  toggleQr, adjustScore, restoreState, isBoardComplete,
  undo, cancelQuestion, openBuzzers, setAutoOpen, setSoundMuted, testSound
};
