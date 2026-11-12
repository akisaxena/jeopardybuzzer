let selection;
try { selection = JSON.parse(localStorage.getItem('jeopardy-team')); } catch (_) {}
let myTeamId = selection?.teamId || null;
let currentState;
let previousWinner;
let playerName = '';
let wakeLock;
let keepAwake = false;

function rememberTeam() {
  try {
    localStorage.setItem('jeopardy-team', JSON.stringify({ sessionId: currentState.sessionId, teamId: myTeamId }));
  } catch (_) { /* Private browsing may disable storage. */ }
}

const client = createWsClient({
  role: 'player',
  onState: (state) => {
    if ((currentState && currentState.sessionId !== state.sessionId) ||
        (!currentState && selection?.sessionId !== state.sessionId) ||
        !state.teams.some((team) => team.id === myTeamId)) myTeamId = null;
    currentState = state;
    if (state.buzzWinner === myTeamId && state.buzzWinner !== previousWinner &&
        document.getElementById('vibration')?.checked) navigator.vibrate?.(150);
    previousWinner = state.buzzWinner;
    render(state);
  },
  onBuzzRejected: (reason) => {
    if (reason === 'invalid_team') {
      myTeamId = null;
      render(currentState);
    }
    document.getElementById('feedback').textContent = ({
      not_open: 'Buzzers are not open yet.',
      another_team: 'Another team got there first.',
      already_tried: 'Your team already attempted this clue.',
      invalid_team: 'Choose your team again.'
    })[reason] || 'Buzz not accepted.';
  }
});

function render(state) {
  const root = document.getElementById('root');
  const team = state.teams.find((t) => t.id === myTeamId);
  if (!team) {
    const input = document.getElementById('player-name');
    if (input) playerName = input.value;
    root.innerHTML = `<h1>Pick your team</h1>
      ${state.teams.length ? '' : '<p>Waiting for the host to set up teams…</p>'}
      <input id="player-name" placeholder="Your name (optional)" value="${escapeHtml(playerName)}">
      ${state.teams.map((t) => `<button class="team-pick" data-team="${escapeHtml(t.id)}">${escapeHtml(t.name)} · ${t.score}</button>`).join('')}`;
    root.querySelectorAll('.team-pick').forEach((button) => button.addEventListener('click', () => {
      playerName = document.getElementById('player-name').value.trim();
      if (!client.send('join_team', { teamId: button.dataset.team, name: playerName })) return;
      myTeamId = button.dataset.team;
      rememberTeam();
      render(state);
    }));
    return;
  }
  const connected = client.isConnected();
  const canBuzz = connected && state.phase === 'question' && state.buzzOpen &&
    !state.buzzWinner && !state.answeredBy.includes(myTeamId);
  let status = 'Waiting for the next question';
  if (!connected) status = 'Disconnected — reconnecting…';
  else if (state.phase === 'answer') status = 'Answer revealed';
  else if (state.buzzWinner === myTeamId) status = 'Your team buzzed first!';
  else if (state.buzzWinner) status = `${state.teams.find((t) => t.id === state.buzzWinner)?.name || 'Another team'} is answering`;
  else if (state.phase === 'question' && state.answeredBy.includes(myTeamId)) status = 'Your team already attempted this clue';
  else if (state.phase === 'question') status = state.buzzOpen ? 'Buzz now!' : 'Host is reading — wait for buzzers';
  const vibration = document.getElementById('vibration')?.checked ?? true;
  const result = state.lastResult;
  root.innerHTML = `
    <h1>${escapeHtml(team.name)}</h1>
    <div class="score">Your score: <strong>${team.score}</strong></div>
    <p class="game-status" role="status">${escapeHtml(status)}</p>
    ${state.currentQuestion?.isDailyDouble ? '<p class="double">Daily Double · points ×2</p>' : ''}
    <button id="buzz-btn" class="buzz-button" ${canBuzz ? '' : 'disabled'}>BUZZ</button>
    <div id="feedback" role="status">${result?.teamId === myTeamId ? `${result.correct ? 'Correct!' : 'Wrong answer'} ${result.delta > 0 ? '+' : ''}${result.delta} points` : ''}</div>
    <section class="standings" aria-label="All team scores">${state.teams.map((t) =>
      `<div>${escapeHtml(t.name)}: <strong>${t.score}</strong></div>`).join('')}</section>
    <p><button id="change-team">Change / leave team</button></p>
    <label><input id="vibration" type="checkbox" ${vibration ? 'checked' : ''}> Vibrate on successful buzz</label>
    <p><button id="wake-lock">${keepAwake ? 'Allow screen to sleep' : 'Keep screen awake'}</button></p>`;
  document.getElementById('buzz-btn').addEventListener('click', (event) => {
    if (client.send('buzz', { teamId: myTeamId })) event.currentTarget.disabled = true;
  });
  document.getElementById('change-team').addEventListener('click', () => {
    myTeamId = null;
    rememberTeam();
    render(state);
  });
  document.getElementById('wake-lock').addEventListener('click', async () => {
    if (!navigator.wakeLock) {
      document.getElementById('feedback').textContent = 'Screen wake lock is unavailable in this browser or on this HTTP connection.';
      return;
    }
    keepAwake = !keepAwake;
    if (keepAwake) await requestWakeLock();
    else await wakeLock?.release();
    render(currentState);
  });
}

async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock.request('screen'); }
  catch (_) { keepAwake = false; }
}
document.addEventListener('visibilitychange', () => {
  if (keepAwake && document.visibilityState === 'visible') requestWakeLock();
});
document.addEventListener('ws-disconnected', () => { if (currentState) render(currentState); });
document.addEventListener('ws-connected', () => { if (currentState) render(currentState); });
