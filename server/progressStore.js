// Study tracker: keeps every session's per-clue rulings and turns them into
// mastery, review lists and spaced-review due dates for one learner (a team name).
const fs = require('fs');
const path = require('path');
const { readGame } = require('./gameStore');

const STATE_DIR = process.env.STATE_DIR || path.join(__dirname, '..', 'state');
const PLANS_DIR = process.env.PLANS_DIR || path.join(__dirname, '..', 'plans');
const DAY = 24 * 60 * 60 * 1000;
// Spaced review: a miss comes back after 2 days, a shaky clue after a week.
const REVIEW_DELAY = { miss: 2 * DAY, shaky: 7 * DAY };

function progressPath() {
  return path.join(STATE_DIR, 'progress.json');
}

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(progressPath(), 'utf8'));
    return data && typeof data.sessions === 'object' ? data : { sessions: {} };
  } catch (_) {
    return { sessions: {} };
  }
}

function write(data) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const target = progressPath();
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(data));
  fs.renameSync(`${target}.tmp`, target);
}

// Mirror the live session's outcomes. Undo/cancel shrink them, so overwrite rather than append.
function record(snapshot) {
  if (!snapshot?.gameId || !snapshot.sessionId) return;
  const data = load();
  const outcomes = snapshot.outcomes || {};
  const existing = data.sessions[snapshot.sessionId];
  if (!Object.keys(outcomes).length) {
    if (!existing) return;
    delete data.sessions[snapshot.sessionId];
  } else {
    const now = new Date().toISOString();
    data.sessions[snapshot.sessionId] = {
      gameId: snapshot.gameId,
      gameName: snapshot.game?.name || snapshot.gameId,
      mode: snapshot.mode || 'full',
      startedAt: existing?.startedAt || now,
      updatedAt: now,
      teams: (snapshot.teams || []).map((t) => t.name),
      outcomes
    };
  }
  write(data);
}

function orderedSessions(data) {
  return Object.entries(data.sessions)
    .map(([id, session]) => ({ id, ...session }))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

function learners(sessions) {
  const counts = new Map();
  sessions.forEach((s) => new Set(s.teams).forEach((name) => counts.set(name, (counts.get(name) || 0) + 1)));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

// What one session says about the learner on one clue, or null when it says nothing.
function learnerResult(outcome, learner, teams) {
  if (outcome.correct === learner) return outcome.flagged ? 'guess' : 'correct';
  if (outcome.wrong.includes(learner)) return 'wrong';
  // Nobody got it and the learner was playing: she didn't know it either.
  if (outcome.done && !outcome.correct && teams.includes(learner)) return 'missed';
  return null;
}

function clueStatus(attempts) {
  const last = attempts[attempts.length - 1];
  if (last.result === 'wrong' || last.result === 'missed') return 'miss';
  if (last.result === 'guess') return 'shaky';
  const lastSlip = attempts.map((a) => a.result).findLastIndex((r) => r !== 'correct');
  if (lastSlip === -1) return 'solid';
  return attempts.length - 1 - lastSlip >= 2 ? 'solid' : 'shaky';
}

function gameOrNull(gameId) {
  try { return readGame(gameId); } catch (_) { return null; }
}

function summary({ learner, now = Date.now() } = {}) {
  const sessions = orderedSessions(load());
  const people = learners(sessions);
  const who = learner && people.includes(learner) ? learner : people[0] || null;
  const games = new Map();
  for (const session of sessions) {
    if (!who || !session.teams.includes(who)) continue;
    if (!games.has(session.gameId)) {
      games.set(session.gameId, { gameId: session.gameId, name: session.gameName, sessions: 0, lastPlayed: null, attempts: {} });
    }
    const entry = games.get(session.gameId);
    entry.sessions += 1;
    entry.lastPlayed = session.updatedAt;
    for (const [key, outcome] of Object.entries(session.outcomes)) {
      const result = learnerResult(outcome, who, session.teams);
      if (!result) continue;
      (entry.attempts[key] = entry.attempts[key] || []).push({ at: session.updatedAt, result, mode: session.mode });
    }
  }

  const boards = [];
  for (const entry of games.values()) {
    const game = gameOrNull(entry.gameId);
    if (!game) continue;
    const counts = { solid: 0, shaky: 0, miss: 0 };
    let tries = 0;
    let rights = 0;
    const review = [];
    for (const [key, attempts] of Object.entries(entry.attempts)) {
      const [c, q] = key.split(':').map(Number);
      const clue = game.categories[c]?.questions[q];
      if (!clue) continue;
      const status = clueStatus(attempts);
      counts[status] += 1;
      tries += attempts.length;
      rights += attempts.filter((a) => a.result === 'correct' || a.result === 'guess').length;
      if (status !== 'solid') {
        const dueAt = Date.parse(attempts[attempts.length - 1].at) + REVIEW_DELAY[status];
        review.push({
          key, status, dueAt: new Date(dueAt).toISOString(), due: dueAt <= now,
          category: game.categories[c].name, value: clue.value,
          question: clue.question, answer: clue.answer,
          history: attempts.map((a) => a.result)
        });
      }
    }
    review.sort((a, b) => (a.status === b.status ? a.dueAt.localeCompare(b.dueAt) : a.status === 'miss' ? -1 : 1));
    const total = game.categories.reduce((n, cat) => n + cat.questions.length, 0);
    boards.push({
      gameId: entry.gameId, name: game.name, sessions: entry.sessions, lastPlayed: entry.lastPlayed,
      totalClues: total, attempted: counts.solid + counts.shaky + counts.miss, ...counts,
      accuracy: tries ? Math.round((rights / tries) * 100) : null,
      mastery: Math.round((counts.solid / total) * 100),
      dueNow: review.filter((r) => r.due).length,
      review
    });
  }
  return { learner: who, learners: people, boards };
}

function reviewKeys(gameId, learner) {
  const board = summary({ learner }).boards.find((b) => b.gameId === gameId);
  return board ? board.review.map((r) => r.key) : [];
}

function plans() {
  try {
    return fs.readdirSync(PLANS_DIR).filter((f) => f.endsWith('.json')).sort()
      .map((f) => JSON.parse(fs.readFileSync(path.join(PLANS_DIR, f), 'utf8')));
  } catch (_) {
    return [];
  }
}

module.exports = { record, load, summary, reviewKeys, plans, learnerResult, clueStatus };
