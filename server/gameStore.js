const fs = require('fs');
const path = require('path');

const GAMES_DIR = process.env.GAMES_DIR || path.join(__dirname, '..', 'games');
const GAME_ID = /^[a-z0-9][a-z0-9-]*$/;
const SOURCE_PREFIX = '~source~';

function slugify(name) {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function sourceId(relativeFile) {
  const legacy = /^([a-z0-9][a-z0-9-]*)\/game\.json$/.exec(relativeFile);
  return legacy ? legacy[1] : SOURCE_PREFIX + Buffer.from(relativeFile).toString('base64url');
}

function gameFile(id) {
  if (typeof id !== 'string') throw new Error('Invalid game ID.');
  if (GAME_ID.test(id)) return path.join(GAMES_DIR, id, 'game.json');
  if (!id.startsWith(SOURCE_PREFIX)) throw new Error('Invalid game ID.');
  const encoded = id.slice(SOURCE_PREFIX.length);
  const relativeFile = Buffer.from(encoded, 'base64url').toString('utf8');
  const parts = relativeFile.split('/');
  if (!encoded || Buffer.from(relativeFile).toString('base64url') !== encoded ||
      parts.some(part => !part || part.startsWith('.') || /[\\\0]/.test(part)) ||
      !/\.json$/i.test(relativeFile) || path.posix.isAbsolute(relativeFile) ||
      sourceId(relativeFile) !== id) {
    throw new Error('Invalid game ID.');
  }
  return path.join(GAMES_DIR, ...parts);
}

function gameDir(id) {
  return path.dirname(gameFile(id));
}

function imageDirectory(id) {
  return path.join(gameDir(id), 'images');
}

function uniqueSlug(name) {
  const base = slugify(name) || 'game';
  let slug;
  do {
    slug = `${base}-${Math.floor(100 + Math.random() * 900)}`;
  } while (fs.existsSync(gameDir(slug)));
  return slug;
}

function scanGames() {
  const games = [];
  const issues = [];
  function visit(relativeDir) {
    let entries;
    try {
      entries = fs.readdirSync(path.join(GAMES_DIR, relativeDir), { withFileTypes: true });
    } catch (error) {
      if (!relativeDir && error.code === 'ENOENT') return;
      issues.push({ path: relativeDir || '.', message: error.message });
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        issues.push({ path: relative, message: 'Symbolic links are not scanned. Put the game files inside this games folder.' });
      } else if (entry.isDirectory()) {
        if (entry.name.toLowerCase() !== 'images') visit(relative);
      } else if (entry.isFile() && /\.json$/i.test(entry.name)) {
        try {
          const id = sourceId(relative);
          games.push({ ...readGame(id), source: relative });
        } catch (error) {
          issues.push({ path: relative, message: error.message });
        }
      }
    }
  }
  visit('');
  // Natural order, so "Board 2" comes before "Board 10" and "-02" before "-11".
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  games.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.source, b.source));
  return { games, issues, directory: path.resolve(GAMES_DIR) };
}

function listGames() {
  return scanGames().games;
}

function readGame(slug) {
  const filePath = gameFile(slug);
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected a game object.');
  const fallbackName = path.basename(filePath).toLowerCase() === 'game.json' ?
    path.basename(path.dirname(filePath)) : path.basename(filePath, path.extname(filePath));
  // Storage location is authoritative: AI-generated IDs may be missing or duplicated.
  const game = { ...data, id: slug, name: data.name || data.title || fallbackName };
  validateGame(game);
  return game;
}

function createGame({ name, categoryCount, questionCount }) {
  if (typeof name !== 'string' || !name.trim() ||
      !Number.isInteger(categoryCount) || categoryCount < 1 || categoryCount > 12 ||
      !Number.isInteger(questionCount) || questionCount < 1 || questionCount > 12) {
    throw new Error('Enter a game name and 1–12 categories/questions.');
  }
  const slug = uniqueSlug(name);
  fs.mkdirSync(path.join(gameDir(slug), 'images'), { recursive: true });

  const categories = Array.from({ length: categoryCount }, (_, i) => ({
    name: `Category ${i + 1}`,
    questions: Array.from({ length: questionCount }, (_, j) => ({
      value: (j + 1) * 100,
      question: '',
      answer: '',
      image: null,
      answerImage: null
    }))
  }));

  const game = { id: slug, name, createdAt: new Date().toISOString(), categories };
  writeGame(slug, game);
  return game;
}

function writeGame(slug, game) {
  validateGame(game);
  game.id = slug;
  const filePath = gameFile(slug);
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(game, null, 2));
  fs.renameSync(`${filePath}.tmp`, filePath);
}

function saveImage(slug, filename, buffer) {
  const imagesDir = path.join(gameDir(slug), 'images');
  fs.mkdirSync(imagesDir, { recursive: true });
  fs.writeFileSync(path.join(imagesDir, filename), buffer);
  return `images/${filename}`;
}

function validateGame(game) {
  if (!game || typeof game.name !== 'string' || !game.name.trim() ||
      !Array.isArray(game.categories) || game.categories.length < 1 || game.categories.length > 12) {
    throw new Error('A game needs a name and 1–12 categories.');
  }
  const rows = game.categories[0]?.questions?.length;
  if (!Number.isInteger(rows) || rows < 1 || rows > 12) throw new Error('Use 1–12 clues per category.');
  for (const category of game.categories) {
    if (typeof category.name !== 'string' || !Array.isArray(category.questions) || category.questions.length !== rows) {
      throw new Error('All categories must have names and the same number of clues.');
    }
    for (const question of category.questions) {
      if (!question || typeof question.question !== 'string' || typeof question.answer !== 'string' ||
          !Number.isSafeInteger(question.value) || question.value <= 0 || question.value > 1000000) {
        throw new Error('Clues need text fields and a positive whole-number value (up to 1,000,000).');
      }
      for (const field of ['image', 'answerImage']) {
        if (question[field] != null && !/^images\/[^/\\]+$/.test(question[field])) {
          throw new Error('Images must be files inside the game’s images folder.');
        }
      }
    }
  }
}

function exportGame(slug) {
  const game = readGame(slug);
  const images = {};
  for (const category of game.categories) {
    for (const question of category.questions) {
      for (const image of [question.image, question.answerImage].filter(Boolean)) {
        const file = path.join(gameDir(slug), image);
        if (fs.existsSync(file)) images[image] = fs.readFileSync(file).toString('base64');
      }
    }
  }
  return { format: 'home-jeopardy-v1', game, images };
}

function importGame(bundle) {
  if (bundle?.format !== 'home-jeopardy-v1') throw new Error('Choose a Home Jeopardy export file.');
  validateGame(bundle.game);
  const game = JSON.parse(JSON.stringify(bundle.game));
  const images = bundle.images || {};
  const referenced = new Set(game.categories.flatMap(category =>
    category.questions.flatMap(q => [q.image, q.answerImage].filter(Boolean))));
  for (const image of referenced) {
    if (typeof images[image] !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(images[image])) {
      throw new Error(`Missing or invalid image: ${image}`);
    }
  }
  game.id = uniqueSlug(game.name);
  game.createdAt = new Date().toISOString();
  fs.mkdirSync(path.join(gameDir(game.id), 'images'), { recursive: true });
  for (const image of referenced) saveImage(game.id, path.basename(image), Buffer.from(images[image], 'base64'));
  writeGame(game.id, game);
  return game;
}

module.exports = { slugify, uniqueSlug, listGames, readGame, createGame, writeGame, saveImage,
  validateGame, exportGame, importGame, scanGames, imageDirectory };
