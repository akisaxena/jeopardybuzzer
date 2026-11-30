let bulbs = [];
let currentState = null;
let uiMode = 'setup';
let selectedGameId = null;
let seenFirstState = false;
let timerInterval;

const client = createWsClient({
  role: 'host',
  onState: (state) => {
    currentState = state;
    if (!seenFirstState) {
      seenFirstState = true;
      if (state.game && state.teams.length) {
        uiMode = 'play';
        selectedGameId = state.gameId;
      }
    }
    render(state);
  }
});

const addTeamBtn = document.getElementById('add-team-btn');
addTeamBtn.disabled = true;

fetch('/api/bulbs').then((r) => r.json()).then((data) => {
  bulbs = data;
  addTeamBtn.disabled = false;
});

let gamesList = [];
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

// "ISSO Grade 7 — Board 3: Agriculture" → series "ISSO Grade 7", title "Board 3: Agriculture".
function splitSeries(name) {
  const at = name.indexOf(' — ');
  return at > 0 ? { series: name.slice(0, at), title: name.slice(at + 3) } : { series: '', title: name };
}

function groupGames(games) {
  const sorted = [...games].sort((a, b) => naturalOrder.compare(a.name, b.name));
  const saved = sorted.filter((g) => g.hasSavedSession)
    .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  const seriesCount = new Map();
  sorted.forEach((g) => { const { series } = splitSeries(g.name); if (series) seriesCount.set(series, (seriesCount.get(series) || 0) + 1); });
  const groups = new Map();
  if (saved.length) groups.set('In progress', saved.map((g) => ({ game: g, label: g.name })));
  for (const g of sorted) {
    if (g.hasSavedSession) continue;
    const { series, title } = splitSeries(g.name);
    const isSeries = series && seriesCount.get(series) > 1;
    const key = isSeries ? series : 'Other games';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ game: g, label: isSeries ? title : g.name });
  }
  // Keep "In progress" first, series alphabetically, "Other games" last.
  return [...groups.entries()].sort(([a], [b]) =>
    (a === 'In progress' ? -1 : b === 'In progress' ? 1 : a === 'Other games' ? 1 : b === 'Other games' ? -1 : naturalOrder.compare(a, b)));
}

function savedSummary(g) {
  const when = g.savedAt ? new Date(g.savedAt).toLocaleString() : '';
  const scores = g.teams?.map((t) => `${t.name}: ${t.score}`).join(', ') || '';
  return [when, scores].filter(Boolean).join(' · ');
}

function renderGamesList() {
  const list = document.getElementById('games-list');
  const query = document.getElementById('game-search').value.trim().toLowerCase();
  const matches = (g) => !query || `${g.name} ${g.source}`.toLowerCase().includes(query);
  const groups = groupGames(gamesList.filter(matches));
  document.getElementById('games-count').textContent = query
    ? `${groups.reduce((n, [, items]) => n + items.length, 0)} of ${gamesList.length}`
    : `${gamesList.length} game${gamesList.length === 1 ? '' : 's'}`;
  if (!groups.length) {
    list.innerHTML = `<p class="games-empty">${gamesList.length ? 'No games match that search.' : 'No games found in the games folder.'}</p>`;
    return;
  }
  list.innerHTML = groups.map(([name, items]) => `
    <details class="game-group" open>
      <summary>${escapeHtml(name)}<span class="group-count">${items.length}</span></summary>
      ${items.map(({ game: g, label }) => `<button class="game-card" data-id="${escapeHtml(g.id)}" title="${escapeHtml(g.source)}">${escapeHtml(label)}${g.hasSavedSession ? ` <span class="saved-badge">saved</span><span class="card-sub">${escapeHtml(savedSummary(g))}</span>` : ''}</button>`).join('')}
    </details>`).join('');
  list.querySelectorAll('.game-card').forEach((btn) => {
    btn.addEventListener('click', () => selectGame(btn.dataset.id));
  });
  highlightSelectedGame();
}

async function loadGamesList() {
  try {
    const response = await fetch('/api/game-library');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    if (!Array.isArray(data.games)) throw new Error('Server returned an invalid game list.');
    gamesList = data.games;
    renderLibraryStatus(data);
    renderGamesList();
  } catch (error) {
    document.getElementById('games-list').textContent = `Could not load games: ${error.message}`;
  }
}
loadGamesList();
document.getElementById('refresh-games').addEventListener('click', loadGamesList);

const gameSearch = document.getElementById('game-search');
gameSearch.addEventListener('input', renderGamesList);
gameSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    const first = document.querySelector('#games-list .game-card');
    if (first) selectGame(first.dataset.id);
  } else if (event.key === 'Escape') {
    gameSearch.value = '';
    renderGamesList();
  }
});

// The overlay starts below the top bar so every page link stays reachable while choosing a game.
function positionOverlay() {
  document.getElementById('setup-overlay').style.top = `${document.querySelector('.topbar').offsetHeight}px`;
}
window.addEventListener('resize', positionOverlay);

let joinUrl = '';
fetch('/api/server-info').then((r) => r.json()).then((info) => {
  joinUrl = info.buzzUrl || '';
  document.getElementById('copy-join-btn').title = joinUrl ? `Copy ${joinUrl}` : 'Copy the player join link';
}).catch(() => {});
document.getElementById('copy-join-btn').addEventListener('click', async () => {
  const btn = document.getElementById('copy-join-btn');
  const url = joinUrl || new URL('/buzz', location.href).href;
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; } catch (_) {
    // Clipboard API needs HTTPS or localhost; fall back to a hidden text field.
    const field = Object.assign(document.createElement('textarea'), { value: url });
    document.body.appendChild(field);
    field.select();
    try { copied = document.execCommand('copy'); } catch (_) {}
    field.remove();
  }
  btn.textContent = copied ? 'Copied!' : url;
  setTimeout(() => { btn.textContent = 'Copy player link'; }, copied ? 1500 : 6000);
});

function highlightSelectedGame() {
  document.querySelectorAll('.game-card').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.id === selectedGameId);
  });
  const game = gamesList.find((g) => g.id === selectedGameId);
  const title = document.getElementById('detail-title');
  title.hidden = !game;
  title.textContent = game ? game.name : '';
  document.getElementById('detail-empty').hidden = Boolean(game);
}

function selectGame(gameId) {
  if (currentState?.game && currentState.gameId !== gameId &&
      !confirm('Switch games? Current progress is saved and can be resumed.')) return;
  selectedGameId = gameId;
  highlightSelectedGame();
  const game = gamesList.find((g) => g.id === gameId);
  const resumeBlock = document.getElementById('resume-block');
  const teamBlock = document.getElementById('team-setup-block');

  showReviewOption(gameId);
  if (game && game.hasSavedSession) {
    document.getElementById('resume-summary').textContent =
      `This game has an in-progress session saved${savedSummary(game) ? ` (${savedSummary(game)})` : ''}. Continue where you left off, or start over?`;
    resumeBlock.style.display = 'block';
    teamBlock.style.display = 'none';
  } else {
    resumeBlock.style.display = 'none';
    client.send('load_game', { gameId });
    teamBlock.style.display = 'block';
    document.getElementById('teams-setup').innerHTML = '';
    loadTeamPreset();
  }
  // On narrow screens the setup sits below the list; bring it into view.
  if (window.matchMedia?.('(max-width: 760px)').matches) {
    document.querySelector('.game-detail').scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }
}

// The learner is the team name the study tracker follows (chosen on /progress).
function learnerName() {
  try { return localStorage.getItem('jeopardy-learner') || ''; } catch (_) { return ''; }
}

async function showReviewOption(gameId) {
  const block = document.getElementById('review-block');
  block.style.display = 'none';
  try {
    const progress = await (await fetch(`/api/progress?learner=${encodeURIComponent(learnerName())}`)).json();
    const board = progress.boards?.find((b) => b.gameId === gameId);
    if (selectedGameId !== gameId || !board || !board.review.length) return;
    const misses = board.review.filter((r) => r.status === 'miss').length;
    document.getElementById('review-summary').textContent =
      `${progress.learner} has ${board.review.length} clue(s) to review here (${misses} missed, ${board.review.length - misses} shaky; ${board.dueNow} due now). A review round plays only those clues.`;
    block.style.display = 'block';
  } catch (_) { /* Progress is optional; the normal game flow still works. */ }
}

document.getElementById('review-round-btn').addEventListener('click', () => {
  const game = gamesList.find((g) => g.id === selectedGameId);
  if (game?.hasSavedSession && !confirm('Start a review round? The saved in-progress game for this board will be replaced (its results are already in the tracker).')) return;
  client.send('load_game', { gameId: selectedGameId, review: { learner: learnerName() } });
  document.getElementById('resume-block').style.display = 'none';
  document.getElementById('review-block').style.display = 'none';
  document.getElementById('team-setup-block').style.display = 'block';
  document.getElementById('teams-setup').innerHTML = '';
  loadTeamPreset();
});

document.getElementById('flag-review-btn').addEventListener('click', () => client.send('flag_review'));

document.getElementById('resume-game-btn').addEventListener('click', () => {
  client.send('resume_session', { gameId: selectedGameId });
  uiMode = 'play';
  render(currentState);
});

document.getElementById('start-fresh-btn').addEventListener('click', () => {
  if (!confirm('Start a new game? Saved scores and progress for this game will be replaced.')) return;
  client.send('load_game', { gameId: selectedGameId });
  document.getElementById('resume-block').style.display = 'none';
  document.getElementById('team-setup-block').style.display = 'block';
  document.getElementById('teams-setup').innerHTML = '';
  loadTeamPreset();
});

document.getElementById('add-team-btn').addEventListener('click', () => addTeamRow());

function addTeamRow(prefillName, prefillBulbId, teamId) {
  const container = document.getElementById('teams-setup');
  const row = document.createElement('div');
  row.className = 'team-row';
  if (teamId) row.dataset.teamId = teamId;
  row.innerHTML = `
    <input type="text" class="team-name" placeholder="Team name" value="${escapeHtml(prefillName || '')}" />
    <select class="team-bulb" ${bulbs.length ? '' : 'hidden'}><option value="">No bulb</option>${bulbs.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === prefillBulbId ? 'selected' : ''}>${escapeHtml(b.id)}</option>`).join('')}</select>
    <button type="button" class="test-bulb-btn" ${bulbs.length ? '' : 'hidden'}>Test Bulb</button>
    <button type="button" class="remove-team-btn" aria-label="Remove team">×</button>
  `;
  row.querySelector('.remove-team-btn').addEventListener('click', () => row.remove());
  row.querySelector('.test-bulb-btn').addEventListener('click', () => {
    client.send('test_bulb', { bulbId: row.querySelector('.team-bulb').value });
  });
  container.appendChild(row);
}

document.getElementById('start-game-btn').addEventListener('click', () => {
  const rows = document.querySelectorAll('.team-row');
  const teams = Array.from(rows)
    .map((row) => ({
      id: row.dataset.teamId || undefined,
      name: row.querySelector('.team-name').value.trim(),
      bulbId: row.querySelector('.team-bulb').value
    }));
  if (!teams.length || teams.some(t => !t.name) ||
      new Set(teams.map(t => t.name.toLowerCase())).size !== teams.length) {
    alert('Add at least one team. Use unique, non-blank names.');
    return;
  }
  if (!client.send('setup_teams', { teams })) return;
  client.send('set_auto_open', { enabled: document.getElementById('auto-open').checked });
  try { localStorage.setItem('jeopardy-team-preset', JSON.stringify(teams.map(({ name, bulbId }) => ({ name, bulbId })))); } catch (_) {}
  uiMode = 'play';
  render(currentState);
});

document.getElementById('settings-btn').addEventListener('click', () => {
  uiMode = 'setup';
  document.getElementById('resume-block').style.display = 'none';
  const container = document.getElementById('teams-setup');
  container.innerHTML = '';
  if (currentState && currentState.teams.length) {
    currentState.teams.forEach((t) => addTeamRow(t.name, t.bulbId, t.id));
    document.getElementById('team-setup-block').style.display = 'block';
  }
  if (currentState && currentState.gameId) {
    selectedGameId = currentState.gameId;
  }
  highlightSelectedGame();
  document.getElementById('auto-open').checked = currentState?.autoOpen || false;
  loadGamesList().then(() => {
    document.querySelector('.game-card.selected')?.scrollIntoView?.({ block: 'nearest' });
  });
  render(currentState);
});

document.getElementById('start-intro-btn').addEventListener('click', () => client.send('start_intro'));
document.getElementById('next-category-btn').addEventListener('click', () => client.send('next_category'));
document.getElementById('end-intro-btn').addEventListener('click', () => client.send('end_intro'));
document.getElementById('reset-buzzer-btn').addEventListener('click', () => client.send('reset_buzzer'));
document.getElementById('close-question-btn').addEventListener('click', () => client.send('close_question'));
document.getElementById('reveal-answer-btn').addEventListener('click', () => client.send('reveal_answer'));
document.getElementById('qr-toggle-btn').addEventListener('click', () => client.send('toggle_qr'));
document.getElementById('open-buzzers-btn').addEventListener('click', () => client.send('open_buzzers'));
document.getElementById('undo-btn').addEventListener('click', () => client.send('undo'));
document.getElementById('mute-sound').addEventListener('change', (event) => client.send('set_sound_muted', { muted: event.target.checked }));
document.getElementById('test-sound').addEventListener('click', () => client.send('test_sound'));
document.getElementById('cancel-question-btn').addEventListener('click', () => {
  if (confirm('Return this clue to the board and reverse its correct/wrong points?')) client.send('cancel_question');
});
document.getElementById('back-to-game').addEventListener('click', () => { uiMode = 'play'; render(currentState); });
document.getElementById('load-preset-btn').addEventListener('click', () => {
  if (currentState?.teams.length && !confirm('Replace these rows with saved team names? Matching names retain their existing identities.')) return;
  document.getElementById('teams-setup').innerHTML = '';
  loadTeamPreset(true);
});
function loadTeamPreset(preserveIds = false) {
  let teams = [{ name: 'Team 1' }, { name: 'Team 2' }];
  try { teams = JSON.parse(localStorage.getItem('jeopardy-team-preset')) || teams; } catch (_) {}
  teams.forEach(t => addTeamRow(t.name, t.bulbId, preserveIds ? currentState?.teams.find(old => old.name === t.name)?.id : undefined));
}

function render(state) {
  document.getElementById('setup-overlay').style.display = uiMode === 'setup' ? 'flex' : 'none';
  if (uiMode === 'setup') positionOverlay();
  document.querySelector('.layout').style.display = uiMode === 'play' ? 'flex' : 'none';
  if (!state) return;
  document.getElementById('back-to-game').hidden = !state.game || !state.teams.length;
  document.getElementById('start-game-btn').disabled = !state.game || state.gameId !== selectedGameId;
  document.getElementById('undo-btn').disabled = !state.undoLabel;
  document.getElementById('undo-btn').textContent = state.undoLabel ? `Undo: ${state.undoLabel}` : 'Nothing to undo';
  document.getElementById('save-status').textContent = (state.mode === 'review' ? 'Review round · ' : '') +
    (state.saveError || (state.savedAt ? `Saved ${new Date(state.savedAt).toLocaleTimeString()}` : ''));
  const cq = state.currentQuestion;
  const flagged = cq && state.outcomes?.[`${cq.categoryIdx}:${cq.questionIdx}`]?.flagged;
  const flagBtn = document.getElementById('flag-review-btn');
  flagBtn.disabled = !cq;
  flagBtn.textContent = flagged ? '⚑ Flagged for review (undo flag)' : '⚑ Flag for review';
  flagBtn.classList.toggle('primary', Boolean(flagged));
  document.getElementById('mute-sound').checked = Boolean(state.soundMuted);
  const active = state.phase === 'question';
  document.getElementById('open-buzzers-btn').disabled = !active || state.buzzOpen;
  document.getElementById('reveal-answer-btn').disabled = !active;
  document.getElementById('reset-buzzer-btn').disabled = !active || !state.buzzWinner;
  document.getElementById('close-question-btn').disabled = !state.currentQuestion;
  document.getElementById('cancel-question-btn').disabled = !state.currentQuestion;
  document.getElementById('qr-toggle-btn').textContent = state.showQr ? 'Hide QR Codes' : 'Show QR Codes';
  renderBoardGrid(state);
  renderQuestionPanel(state);
  renderSidebarAnswer(state);
  renderScoreAdjust(state);
  renderTeamScores(state);
}

function renderScoreAdjust(state) {
  const root = document.getElementById('score-adjust');
  root.innerHTML = state.teams.map((t) => `
    <div class="score-adjust-row">
      <span class="team-name">${escapeHtml(t.name)}</span>
      <span class="score-value">${t.score}</span>
      <button class="score-minus-btn" data-team="${t.id}">-100</button>
      <button class="score-plus-btn" data-team="${t.id}">+100</button>
      <button class="score-set-btn" data-team="${t.id}">Set</button>
    </div>
  `).join('');

  root.querySelectorAll('.score-plus-btn').forEach((btn) =>
    btn.addEventListener('click', () => client.send('adjust_score', { teamId: btn.dataset.team, delta: 100 })));
  root.querySelectorAll('.score-minus-btn').forEach((btn) =>
    btn.addEventListener('click', () => client.send('adjust_score', { teamId: btn.dataset.team, delta: -100 })));
  root.querySelectorAll('.score-set-btn').forEach((btn) => btn.addEventListener('click', () => {
    const team = currentState.teams.find(t => t.id === btn.dataset.team);
    const value = prompt(`Set ${team.name}'s score to:`, team.score);
    if (value === null) return;
    if (!value.trim() || !Number.isSafeInteger(Number(value))) return alert('Enter a whole-number score.');
    client.send('adjust_score', { teamId: team.id, delta: Number(value) - team.score });
  }));
}

function renderBoardGrid(state) {
  const root = document.getElementById('board-grid');
  if (!state.game) { root.innerHTML = ''; return; }
  let html = '';
  state.game.categories.forEach((category, cIdx) => {
    html += `<div class="column"><div class="header">${escapeHtml(category.name)}</div>`;
    category.questions.forEach((q, qIdx) => {
      const answered = state.board[cIdx][qIdx] === 'answered';
      html += `<button class="cell" data-c="${cIdx}" data-q="${qIdx}" ${answered || state.currentQuestion ? 'disabled' : ''}>${q.value}</button>`;
    });
    html += '</div>';
  });
  root.innerHTML = html;
  root.querySelectorAll('.cell:not(:disabled)').forEach((btn) => {
    btn.addEventListener('click', () => {
      client.send('select_question', { categoryIdx: Number(btn.dataset.c), questionIdx: Number(btn.dataset.q) });
    });
  });
}

function renderQuestionPanel(state) {
  const root = document.getElementById('question-panel');
  if (!state.currentQuestion) {
    root.innerHTML = '<p style="color:#8a8da8;">No question selected — click a cell on the board.</p>';
    clearInterval(timerInterval);
    return;
  }
  const { categoryIdx, questionIdx, questionStartedAt } = state.currentQuestion;
  const question = state.game.categories[categoryIdx].questions[questionIdx];

  root.innerHTML = `
    ${state.phase === 'answer' ? '<div class="status-badge">Answer Revealed</div>' : ''}
    ${state.currentQuestion.isDailyDouble ? `<div class="status-badge">Daily Double · ${question.value} × 2 = ${question.value * 2} points</div>` : ''}
    <div class="q-text">${escapeHtml(question.question)}</div>
    <div class="a-text">Answer: ${escapeHtml(question.answer)}</div>
    ${question.answerImage ? `<img class="answer-image-preview" src="/games/${state.gameId}/${question.answerImage}" title="Shown to players on reveal" />` : ''}
    <div class="timer" id="host-timer">0s</div>
    <div class="buzz-winner">${state.buzzWinner ? escapeHtml(teamName(state, state.buzzWinner)) : state.buzzOpen ? 'Buzzers open' : 'Buzzers closed'}</div>
  `;

  const shouldFreeze = Boolean(state.buzzWinner) || state.phase === 'answer';
  const freezeKey = `${questionStartedAt}:${state.buzzWinner || 'none'}`;
  renderTimerFor('host-timer', questionStartedAt, shouldFreeze, freezeKey, state.currentQuestion.frozenAt);
}

function renderSidebarAnswer(state) {
  const root = document.getElementById('sidebar-answer');
  if (!state.currentQuestion) {
    root.innerHTML = '<p style="color:#8a8da8; font-size:0.85rem;">No question selected.</p>';
    return;
  }
  const { categoryIdx, questionIdx } = state.currentQuestion;
  const question = state.game.categories[categoryIdx].questions[questionIdx];

  root.innerHTML = `
    <div class="a-text">${escapeHtml(question.answer)}</div>
    <div class="buzz-winner">${state.buzzWinner ? escapeHtml(teamName(state, state.buzzWinner)) : 'No buzz yet'}</div>
    <div class="team-buttons">
      ${state.teams.map((t) => `
        <span>
          <span class="team-name">${escapeHtml(t.name)}</span>
          <button class="correct-btn" data-team="${t.id}" ${state.phase !== 'question' || state.answeredBy.includes(t.id) || (state.buzzWinner && state.buzzWinner !== t.id) ? 'disabled' : ''}>Correct</button>
          <button class="wrong-btn" data-team="${t.id}" ${state.phase !== 'question' || state.answeredBy.includes(t.id) || (state.buzzWinner && state.buzzWinner !== t.id) ? 'disabled' : ''}>Wrong</button>
        </span>`).join('')}
    </div>
  `;

  root.querySelectorAll('.correct-btn').forEach((btn) =>
    btn.addEventListener('click', () => client.send('mark_correct', { teamId: btn.dataset.team })));
  root.querySelectorAll('.wrong-btn').forEach((btn) =>
    btn.addEventListener('click', () => client.send('mark_wrong', { teamId: btn.dataset.team })));
}

function setTimerDisplay(el, seconds) {
  el.textContent = `${seconds}s`;
  el.classList.toggle('late', seconds > 15);
}

function renderTimerFor(elementId, startedAt, shouldFreeze, freezeKey, frozenAt) {
  clearInterval(timerInterval);
  const el = document.getElementById(elementId);
  if (!el) return;

  if (shouldFreeze) {
    setTimerDisplay(el, Math.floor(((frozenAt || Date.now()) - startedAt) / 1000));
    return;
  }

  setTimerDisplay(el, Math.floor((Date.now() - startedAt) / 1000));
  timerInterval = setInterval(() => {
    const liveEl = document.getElementById(elementId);
    if (!liveEl) { clearInterval(timerInterval); return; }
    setTimerDisplay(liveEl, Math.floor((Date.now() - startedAt) / 1000));
  }, 250);
}

function teamName(state, teamId) {
  const team = state.teams.find((t) => t.id === teamId);
  return team ? team.name : teamId;
}

function renderTeamScores(state) {
  const root = document.getElementById('team-scores');
  root.innerHTML = state.teams.map((t) => `<div>${escapeHtml(t.name)}: ${t.score}</div>`).join('');
}
