let currentGame = null;
let dirty = false;
let saving = false;
let saveQueue = Promise.resolve();
let modalDirty = false;
let modalSaving = false;

async function request(url, options) {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}
function showError(error) {
  document.getElementById('save-status').textContent = `Not saved: ${error.message}`;
}
window.addEventListener('unhandledrejection', event => { event.preventDefault(); showError(event.reason); });
window.addEventListener('beforeunload', event => { if (dirty || saving || modalDirty || modalSaving) { event.preventDefault(); event.returnValue = ''; } });

async function loadGamesList() {
  try {
    const library = await request('/api/game-library');
    const games = library.games;
    if (!Array.isArray(games)) throw new Error('Server returned an invalid game list.');
    renderLibraryStatus(library);
    const list = document.getElementById('games-list');
    list.innerHTML = games.map((g) => `<button class="game-item" data-id="${escapeHtml(g.id)}">${escapeHtml(g.name)}<small>${escapeHtml(g.source)}</small></button>`).join('');
    list.querySelectorAll('.game-item').forEach((btn) => {
      btn.addEventListener('click', () => openGame(btn.dataset.id));
    });
  } catch (error) {
    document.getElementById('save-status').textContent = `Could not load games: ${error.message}`;
  }
}
loadGamesList();
document.getElementById('refresh-games').addEventListener('click', loadGamesList);

document.getElementById('create-game-btn').addEventListener('click', async () => {
  const name = document.getElementById('new-game-name').value.trim();
  const categoryCount = Number(document.getElementById('new-game-categories').value);
  const questionCount = Number(document.getElementById('new-game-questions').value);
  if (!name || !categoryCount || !questionCount) return;
  const game = await request('/api/games', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, categoryCount, questionCount })
  });
  await loadGamesList();
  openGame(game.id);
});

async function openGame(id) {
  if (modalSaving) return;
  if ((dirty || saving || modalDirty) && !confirm('Leave this game? Unsaved changes may be lost.')) return;
  await saveQueue.catch(() => {});
  currentGame = await request(`/api/games/${id}`);
  dirty = false;
  modalDirty = false;
  document.getElementById('question-modal').style.display = 'none';
  document.getElementById('save-status').textContent = 'Loaded';
  renderGrid();
}

function renderGrid() {
  const root = document.getElementById('editor-grid');
  if (!currentGame) { root.innerHTML = ''; return; }
  let html = '<div class="grid">';
  currentGame.categories.forEach((category, cIdx) => {
    html += `<div class="column"><input class="category-name" data-c="${cIdx}" value="${escapeHtml(category.name)}" />`;
    category.questions.forEach((q, qIdx) => {
      html += `<button class="cell" data-c="${cIdx}" data-q="${qIdx}">${q.value}${!q.question.trim() || !q.answer.trim() ? ' ⚠' : ''}</button>`;
    });
    html += '</div>';
  });
  html += '</div>';
  root.innerHTML = html;
  const incomplete = currentGame.categories.reduce((count, category) =>
    count + category.questions.filter(q => !q.question.trim() || !q.answer.trim()).length, 0);
  document.getElementById('game-check').textContent = incomplete ?
    `${incomplete} clues need a question or answer before game night.` : 'All clues have questions and answers.';

  root.querySelectorAll('.category-name').forEach((input) => {
    input.addEventListener('change', () => {
      currentGame.categories[Number(input.dataset.c)].name = input.value;
      dirty = true;
      saveGame();
    });
  });
  root.querySelectorAll('.cell').forEach((btn) => {
    btn.addEventListener('click', () => openQuestionEditor(Number(btn.dataset.c), Number(btn.dataset.q)));
  });
}

function openQuestionEditor(cIdx, qIdx) {
  if (modalSaving) return;
  if (modalDirty && !confirm('Discard unsaved clue edits?')) return;
  const question = currentGame.categories[cIdx].questions[qIdx];
  const modal = document.getElementById('question-modal');
  modal.style.display = 'block';
  modal.innerHTML = `
    <label>Clue value <input type="number" min="1" max="1000000" id="q-value" value="${question.value}"></label>
    <textarea id="q-text" placeholder="Question">${escapeHtml(question.question)}</textarea>
    <label>Question image (shown when the question is revealed)</label>
    <input type="file" id="q-image" accept="image/*" />
    ${question.image ? `<img src="/games/${currentGame.id}/${question.image}" width="200" />` : ''}
    <label><input id="remove-q-image" type="checkbox"> Remove question image</label>
    <textarea id="a-text" placeholder="Answer">${escapeHtml(question.answer)}</textarea>
    <label>Answer image (shown only when the answer is revealed)</label>
    <input type="file" id="a-image" accept="image/*" />
    ${question.answerImage ? `<img src="/games/${currentGame.id}/${question.answerImage}" width="200" />` : ''}
    <label><input id="remove-a-image" type="checkbox"> Remove answer image</label>
    <button id="save-question-btn">Save</button>
    <button id="close-modal-btn">Close</button>
    <details><summary>Preview clue</summary><div id="clue-preview" class="clue-preview"></div></details>
  `;
  modalDirty = false;
  function updatePreview() {
    const preview = document.getElementById('clue-preview');
    preview.replaceChildren();
    const text = document.createElement('p');
    text.textContent = document.getElementById('q-text').value;
    preview.append(text);
    if (question.image && !document.getElementById('remove-q-image').checked) {
      const image = document.createElement('img');
      image.src = `/games/${currentGame.id}/${question.image}`;
      preview.append(image);
    }
    const answer = document.createElement('p');
    answer.className = 'preview-answer';
    answer.textContent = `Answer: ${document.getElementById('a-text').value}`;
    preview.append(answer);
  }
  updatePreview();
  modal.oninput = () => { modalDirty = true; updatePreview(); };

  document.getElementById('save-question-btn').addEventListener('click', async () => {
    const value = Number(document.getElementById('q-value').value);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) return alert('Enter a positive whole-number value, up to 1,000,000.');
    document.getElementById('save-question-btn').disabled = true;
    document.getElementById('close-modal-btn').disabled = true;
    modalSaving = true;
    const wasDirty = dirty;
    dirty = true;
    const draft = { ...question };
    try {
      draft.value = value;
      draft.question = document.getElementById('q-text').value;
      draft.answer = document.getElementById('a-text').value;
      if (document.getElementById('remove-q-image').checked) draft.image = null;
      if (document.getElementById('remove-a-image').checked) draft.answerImage = null;

      for (const [inputId, field] of [['q-image', 'image'], ['a-image', 'answerImage']]) {
        const input = document.getElementById(inputId);
        if (!input.files[0]) continue;
        const formData = new FormData();
        formData.append('image', input.files[0]);
        const result = await request(`/api/games/${currentGame.id}/images`, {
          method: 'POST', body: formData
        });
        draft[field] = result.path;
      }
      currentGame.categories[cIdx].questions[qIdx] = draft;
      await saveGame();
      modalDirty = false;
      modal.style.display = 'none';
      renderGrid();
    } catch (error) {
      currentGame.categories[cIdx].questions[qIdx] = question;
      dirty = wasDirty;
      showError(error);
    } finally {
      modalSaving = false;
      document.getElementById('save-question-btn').disabled = false;
      document.getElementById('close-modal-btn').disabled = false;
    }
  });

  document.getElementById('close-modal-btn').addEventListener('click', () => {
    if (modalDirty && !confirm('Discard unsaved clue edits?')) return;
    modal.style.display = 'none';
    modalDirty = false;
  });
}

async function saveGame() {
  const game = currentGame;
  const body = JSON.stringify(game);
  saving = true;
  document.getElementById('save-status').textContent = 'Saving…';
  const operation = saveQueue.catch(() => {}).then(() => request(`/api/games/${game.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body
  }));
  saveQueue = operation;
  try {
    await operation;
    if (body === JSON.stringify(currentGame)) dirty = false;
    document.getElementById('save-status').textContent = `Saved ${new Date().toLocaleTimeString()}`;
  } finally {
    if (saveQueue === operation) saving = false;
  }
}

document.getElementById('duplicate-game').addEventListener('click', async () => {
  if (!currentGame) return;
  if (dirty || saving || modalDirty || modalSaving) return alert('Save your edits before duplicating.');
  const game = await request(`/api/games/${currentGame.id}/duplicate`, { method: 'POST' });
  await loadGamesList();
  await openGame(game.id);
});
document.getElementById('export-game').addEventListener('click', () => {
  if (!currentGame) return;
  if (dirty || saving || modalDirty || modalSaving) return alert('Save your edits before exporting.');
  location.href = `/api/games/${currentGame.id}/export`;
});
document.getElementById('import-game').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const bundle = JSON.parse(await file.text());
  const game = await request('/api/games/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bundle)
  });
  await loadGamesList();
  await openGame(game.id);
  event.target.value = '';
});
