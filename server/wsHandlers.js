const state = require('./state');
const sessionStore = require('./sessionStore');
const progressStore = require('./progressStore');

function connectionRole(req) {
  const url = new URL(req.url, 'http://localhost');
  const role = url.searchParams.get('role');
  return role === 'host' || role === 'board' ? role : 'player';
}

function redactedState(role) {
  const snapshot = JSON.parse(JSON.stringify(state.getState()));
  snapshot.undoLabel = snapshot.history?.at(-1)?.label || null;
  delete snapshot.history;
  delete snapshot.dailyDouble;
  if (role === 'host' || !snapshot.game) return snapshot;
  delete snapshot.outcomes;

  snapshot.game.categories.forEach((category, cIdx) => {
    category.questions.forEach((question, qIdx) => {
      const isRevealed = snapshot.phase === 'answer' &&
        snapshot.currentQuestion &&
        snapshot.currentQuestion.categoryIdx === cIdx &&
        snapshot.currentQuestion.questionIdx === qIdx;
      if (!isRevealed) {
        question.answer = null;
        question.answerImage = null;
      }
    });
  });
  return snapshot;
}

function sendState(ws) {
  ws.send(JSON.stringify({ type: 'state_update', state: redactedState(ws.role) }));
}

function broadcast(wss) {
  wss.clients.forEach((client) => {
    if (client.readyState === 1) sendState(client);
  });
}

function handleMessage(ws, msg, wss) {
  const playerActions = new Set(['join_team', 'buzz']);
  if (ws.role !== 'host' && !playerActions.has(msg.type)) throw new Error('Use the host page for game controls.');
  if (msg.sessionId && msg.sessionId !== state.getState().sessionId) {
    throw new Error('The game changed. Please try again.');
  }
  switch (msg.type) {
    case 'join_team':
      state.joinTeam(msg.teamId, msg.name);
      break;
    case 'buzz': {
      const result = state.buzz(msg.teamId);
      if (!result.accepted) {
        state.rejectBuzz();
        ws.send(JSON.stringify({ type: 'buzz_rejected', reason: result.reason }));
        return;
      }
      break;
    }
    case 'setup_teams':
      state.setupTeams(msg.teams);
      break;
    case 'test_bulb':
      state.testBulb(msg.bulbId);
      break;
    case 'load_game':
      state.loadGame(msg.gameId, msg.review
        ? { onlyCells: progressStore.reviewKeys(msg.gameId, msg.review.learner) }
        : {});
      break;
    case 'flag_review':
      state.flagForReview();
      break;
    case 'resume_session': {
      const saved = sessionStore.load(msg.gameId);
      if (!saved) throw new Error('No saved progress found for this game.');
      state.restoreState(saved);
      break;
    }
    case 'start_intro':
      state.startIntro();
      break;
    case 'next_category':
      state.nextCategory();
      break;
    case 'end_intro':
      state.endIntro();
      break;
    case 'select_question':
      state.selectQuestion(msg.categoryIdx, msg.questionIdx);
      break;
    case 'reveal_answer':
      state.revealAnswer();
      break;
    case 'mark_correct':
      state.markCorrect(msg.teamId);
      break;
    case 'mark_wrong':
      state.markWrong(msg.teamId);
      break;
    case 'close_question':
      state.closeQuestion();
      break;
    case 'reset_buzzer':
      state.resetBuzzer();
      break;
    case 'open_buzzers':
      state.openBuzzers();
      break;
    case 'set_auto_open':
      state.setAutoOpen(msg.enabled);
      break;
    case 'set_sound_muted':
      state.setSoundMuted(msg.muted);
      break;
    case 'test_sound':
      state.testSound();
      break;
    case 'cancel_question':
      state.cancelQuestion();
      break;
    case 'undo':
      state.undo();
      break;
    case 'toggle_qr':
      state.toggleQr();
      break;
    case 'adjust_score':
      state.adjustScore(msg.teamId, msg.delta);
      break;
    default:
      return;
  }
  state.syncWaitingMusic();
  persistOrCleanup();
  broadcast(wss);
}

function persistOrCleanup() {
  const snapshot = state.getState();
  if (!snapshot.gameId) return;
  try {
    snapshot.savedAt = new Date().toISOString();
    snapshot.saveError = null;
    sessionStore.save(snapshot.gameId, snapshot);
    progressStore.record(snapshot);
  } catch (error) {
    snapshot.saveError = 'Could not save progress to disk. Keep the server running.';
    console.error('Session save failed:', error.message);
  }
}

function attach(wss) {
  wss.on('connection', (ws, req) => {
    ws.role = connectionRole(req);
    sendState(ws);

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch (e) {
        return;
      }
      if (typeof msg !== 'object' || msg === null) {
        return;
      }
      try {
        handleMessage(ws, msg, wss);
      } catch (error) {
        ws.send(JSON.stringify({ type: 'action_error', message: error.message }));
        sendState(ws);
      }
    });
  });
}

module.exports = { attach, broadcast, redactedState };
