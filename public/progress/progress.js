const LEARNER_KEY = 'jeopardy-learner';
const DAY = 24 * 60 * 60 * 1000;

function storedLearner() {
  try { return localStorage.getItem(LEARNER_KEY) || ''; } catch (_) { return ''; }
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} failed`);
  return response.json();
}

function stepOf(step) {
  return typeof step === 'string' ? { game: step } : step;
}

function shortName(name) {
  return String(name).replace(/^ISSO Grade 7 — /, '');
}

function tier(board) {
  if (!board || !board.attempted) return 's-none';
  if (board.mastery >= 80) return 's-high';
  if (board.mastery >= 50) return 's-mid';
  return 's-low';
}

function fmtDate(iso) {
  return iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
}

function today() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function dayOf(dateString) {
  const [y, m, d] = dateString.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

async function render() {
  const [plans, games] = await Promise.all([getJson('/api/plans'), getJson('/api/games')]);
  const progress = await getJson(`/api/progress?learner=${encodeURIComponent(storedLearner())}`);
  const plan = plans[0] || null;
  const names = new Map(games.map((g) => [g.id, g.name]));
  const byId = new Map(progress.boards.map((b) => [b.gameId, b]));

  renderLearner(progress);
  document.getElementById('empty').hidden = progress.boards.length > 0;
  renderCountdown(plan);
  renderNextUp(plan, progress, byId, names);
  renderPlan(plan, byId, names);
  renderSections(plan, byId, names);
  renderBoards(progress);
}

function renderLearner(progress) {
  const select = document.getElementById('learner');
  select.innerHTML = progress.learners.length
    ? progress.learners.map((n) => `<option ${n === progress.learner ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')
    : '<option>(no players yet)</option>';
  select.disabled = !progress.learners.length;
  if (progress.learner) {
    try { localStorage.setItem(LEARNER_KEY, progress.learner); } catch (_) {}
  }
}

document.getElementById('learner').addEventListener('change', (event) => {
  try { localStorage.setItem(LEARNER_KEY, event.target.value); } catch (_) {}
  render();
});

function renderCountdown(plan) {
  const el = document.getElementById('countdown');
  if (!plan?.examDate) { el.textContent = ''; return; }
  const days = Math.round((dayOf(plan.examDate) - today()) / DAY);
  el.textContent = days >= 0
    ? `${days} day(s) to the exam (${plan.examDate}). ${plan.examDateNote || ''}`
    : `Exam date ${plan.examDate} has passed.`;
}

function renderNextUp(plan, progress, byId, names) {
  const items = [];
  const due = progress.boards.filter((b) => b.dueNow > 0).sort((a, b) => b.dueNow - a.dueNow);
  due.slice(0, 3).forEach((b) => items.push(
    `<span class="tag review">Review round</span>${escapeHtml(shortName(b.name))}: ${b.dueNow} clue(s) due`));

  if (plan) {
    const now = today();
    const steps = plan.weeks.flatMap((w) => w.steps.map((s) => ({ ...stepOf(s), week: w })));
    const nextNew = steps.find((s) => !s.replay && !byId.get(s.game)?.attempted);
    if (nextNew) {
      const late = dayOf(nextNew.week.end) < now;
      items.push(`<span class="tag ${late ? 'warn' : ''}">${late ? 'Behind plan' : 'New board'}</span>` +
        `${escapeHtml(shortName(names.get(nextNew.game) || nextNew.game))} <span class="muted">(${escapeHtml(nextNew.week.label)})</span>`);
    }
    const unfinished = steps.find((s) => {
      const b = byId.get(s.game);
      return !s.replay && b && b.attempted < b.totalClues;
    });
    if (unfinished) {
      const b = byId.get(unfinished.game);
      items.push(`<span class="tag">Finish</span>${escapeHtml(shortName(b.name))}: ${b.totalClues - b.attempted} clue(s) not played yet (resume it on the host page)`);
    }
    sectionScores(plan, byId).filter((s) => s.attempted >= 12 && s.score < (plan.sectionTarget || 70)).forEach((s) => {
      items.push(`<span class="tag warn">Strengthen</span>${escapeHtml(s.name)} is at ${s.score}%. Replay the 400–600 clues on: ` +
        s.boards.filter((id) => byId.get(id)?.attempted).map((id) => escapeHtml(shortName(names.get(id) || id).split(':')[0])).join(', '));
    });
  }
  if (!items.length) items.push('All caught up. Nothing due, and every planned board has been played.');
  document.getElementById('next-up').innerHTML = items.map((i) => `<li>${i}</li>`).join('');
}

function renderPlan(plan, byId, names) {
  const card = document.getElementById('plan-card');
  if (!plan) { card.hidden = true; return; }
  document.getElementById('plan-title').textContent = `Board sequence: ${plan.name}`;
  const now = today();
  let order = 0;
  document.getElementById('plan').innerHTML = plan.weeks.map((week) => {
    const current = dayOf(week.start) <= now && now <= dayOf(week.end);
    const chips = week.steps.map(stepOf).map((step) => {
      const b = byId.get(step.game);
      const n = step.replay ? '↻' : ++order;
      const name = shortName(names.get(step.game) || step.game);
      const detail = b?.attempted
        ? `${b.mastery}% mastered · ${b.attempted}/${b.totalClues} played`
        : 'not started';
      return `<div class="chip ${tier(b)} ${step.replay ? 'replay' : ''}" title="${escapeHtml(step.note || '')}">
        ${b?.dueNow ? `<span class="due-badge">${b.dueNow} due</span>` : ''}
        <b>${n}. ${escapeHtml(name)}</b>
        <span>${escapeHtml(step.replay ? `Replay: ${step.note || ''}` : detail)}</span>
        <div class="bar"><span style="width:${b?.mastery || 0}%"></span></div>
      </div>`;
    }).join('');
    return `<div class="week ${current ? 'current' : ''}">
      <div class="week-label"><strong>${escapeHtml(week.label)}${current ? ' · this week' : ''}</strong>
        <span class="muted small">${fmtDate(week.start)} – ${fmtDate(week.end)}</span></div>
      <div class="week-steps"><div class="week-focus">${escapeHtml(week.focus)}</div>${chips}</div>
    </div>`;
  }).join('');
}

function sectionScores(plan, byId) {
  return Object.entries(plan.sections || {}).map(([name, boards]) => {
    let attempted = 0, correct = 0, mastered = 0, total = 0;
    boards.forEach((id) => {
      const b = byId.get(id);
      if (!b) return;
      attempted += b.attempted;
      correct += b.solid + b.shaky;
      mastered += b.solid;
      total += b.totalClues;
    });
    return { name, boards, attempted, score: attempted ? Math.round((correct / attempted) * 100) : null,
      mastered, played: boards.filter((id) => byId.get(id)?.attempted).length };
  });
}

function renderSections(plan, byId) {
  const card = document.getElementById('sections-card');
  if (!plan?.sections) { card.hidden = true; return; }
  const target = plan.sectionTarget || 70;
  document.getElementById('sections').innerHTML =
    '<tr><th>Section</th><th>Boards played</th><th>Clues tried</th><th>Right on latest try</th><th></th></tr>' +
    sectionScores(plan, byId).map((s) => `<tr>
      <td>${escapeHtml(s.name)}</td><td>${s.played}/${s.boards.length}</td><td>${s.attempted}</td>
      <td>${s.score === null ? '—' : `${s.score}%`}</td>
      <td>${s.score === null ? '' : s.attempted < 12 ? '<span class="muted small">too few clues yet</span>'
        : s.score < target ? `<span class="flag-low">below ${target}% target</span>` : '<span class="flag-ok">on track</span>'}</td>
    </tr>`).join('');
}

const HIST = { correct: '✓', guess: '?', wrong: '✗', missed: '–' };

function renderBoards(progress) {
  const boards = [...progress.boards].sort((a, b) => (b.lastPlayed || '').localeCompare(a.lastPlayed || ''));
  document.getElementById('boards').innerHTML = boards.map((b) => `
    <details ${b.dueNow ? 'open' : ''}>
      <summary><b>${escapeHtml(shortName(b.name))}</b>
        <span>${b.mastery}% mastered</span>
        <span>${b.accuracy ?? '—'}% of answers right</span>
        <span class="muted">${b.attempted}/${b.totalClues} played · ${b.sessions} session(s) · last ${fmtDate(b.lastPlayed)}</span>
        <span>${b.review.length ? `${b.review.length} to review${b.dueNow ? ` · <span class="due-badge">${b.dueNow} due</span>` : ''}` : 'nothing to review'}</span>
      </summary>
      ${b.review.length ? `<table class="review">
        <tr><th>Clue</th><th>Answer and why</th><th>Status</th><th>History</th><th>Due</th></tr>
        ${b.review.map((r) => `<tr>
          <td class="clue"><span class="muted small">${escapeHtml(r.category)} · ${r.value}</span><br>${escapeHtml(r.question)}</td>
          <td class="answer">${escapeHtml(r.answer)}</td>
          <td class="status-${r.status}">${r.status === 'miss' ? 'missed' : 'shaky'}</td>
          <td class="hist" title="✓ right · ? flagged guess · ✗ wrong · – nobody knew">${r.history.map((h) => HIST[h]).join(' ')}</td>
          <td>${r.due ? '<span class="due-badge">now</span>' : fmtDate(r.dueAt)}</td>
        </tr>`).join('')}
      </table>` : ''}
    </details>`).join('') || '<p class="muted">No boards played yet.</p>';
}

render().catch((error) => {
  document.querySelector('main').insertAdjacentHTML('afterbegin', `<p class="card">Could not load progress: ${escapeHtml(error.message)}</p>`);
});
