const fs = require('fs');
const path = require('path');

const RAW_DIR = path.join(__dirname, 'raw');
const OUTPUT_DIR = path.join(__dirname, '..', 'data', 'bibles');
const BOOKS_DIR = path.join(__dirname, '..', 'data', 'books');

// Load book name files
const booksFr = JSON.parse(fs.readFileSync(path.join(BOOKS_DIR, 'books_fr.json'), 'utf8'));
const booksEn = JSON.parse(fs.readFileSync(path.join(BOOKS_DIR, 'books_en.json'), 'utf8'));

/**
 * Scrollmapper version definitions.
 * Format: { translation: "...", books: [ { name, chapters: [ { chapter, verses: [ { verse, text } ] } ] } ] }
 * Books have no ID field, and their order is not the 66-book order: the
 * Crampon interleaves Tobit, Judith, Maccabees, Wisdom, Sirach and Baruch.
 * A book's identity therefore comes from its name (SOURCE_BOOK_IDS), never
 * from its position (10/12/2026: from its 17th book on, cra.json carried the
 * text of the wrong book).
 */
const versions = [
  { rawFile: 'FreBDM1744.json', id: 'mar', name: 'Martin 1744', abbr: 'MAR', lang: 'fr' },
  { rawFile: 'FreJND.json', id: 'drb', name: 'Darby Français', abbr: 'DRB', lang: 'fr' },
  { rawFile: 'FreCrampon.json', id: 'cra', name: 'Crampon 1923', abbr: 'CRA', lang: 'fr' },
  { rawFile: 'FrePGR.json', id: 'pgr', name: 'Perret-Gentil et Rilliet', abbr: 'PGR', lang: 'fr' },
  { rawFile: 'FreOltramare1874.json', id: 'olt', name: 'Oltramare 1874', abbr: 'OLT', lang: 'fr' },
  { rawFile: 'FreGeneve1669.json', id: 'gen', name: 'Genève 1669', abbr: 'GEN', lang: 'fr' },
  { rawFile: 'KJV.json', id: 'kjv', name: 'King James Version', abbr: 'KJV', lang: 'en' },
  { rawFile: 'Darby.json', id: 'dby', name: 'Darby English', abbr: 'DBY', lang: 'en' },
];

/**
 * The book names the scrollmapper sources print, mapped to the VerseObs book
 * model (ids 1 to 66, data/books). A name missing from this table and from
 * SET_ASIDE stops the conversion: a human decides where the book belongs.
 */
const SOURCE_BOOK_IDS = {
  'Genesis': 1, 'Exodus': 2, 'Leviticus': 3, 'Numbers': 4, 'Deuteronomy': 5,
  'Joshua': 6, 'Judges': 7, 'Ruth': 8, 'I Samuel': 9, 'II Samuel': 10,
  'I Kings': 11, 'II Kings': 12, 'I Chronicles': 13, 'II Chronicles': 14, 'Ezra': 15,
  'Nehemiah': 16, 'Esther': 17, 'Job': 18, 'Psalms': 19, 'Proverbs': 20,
  'Ecclesiastes': 21, 'Song of Solomon': 22, 'Isaiah': 23, 'Jeremiah': 24, 'Lamentations': 25,
  'Ezekiel': 26, 'Daniel': 27, 'Hosea': 28, 'Joel': 29, 'Amos': 30,
  'Obadiah': 31, 'Jonah': 32, 'Micah': 33, 'Nahum': 34, 'Habakkuk': 35,
  'Zephaniah': 36, 'Haggai': 37, 'Zechariah': 38, 'Malachi': 39, 'Matthew': 40,
  'Mark': 41, 'Luke': 42, 'John': 43, 'Acts': 44, 'Romans': 45,
  'I Corinthians': 46, 'II Corinthians': 47, 'Galatians': 48, 'Ephesians': 49, 'Philippians': 50,
  'Colossians': 51, 'I Thessalonians': 52, 'II Thessalonians': 53, 'I Timothy': 54, 'II Timothy': 55,
  'Titus': 56, 'Philemon': 57, 'Hebrews': 58, 'James': 59, 'I Peter': 60,
  'II Peter': 61, 'I John': 62, 'II John': 63, 'III John': 64, 'Jude': 65,
  'Revelation of John': 66,
};

/**
 * Books a source may hold outside the 66-book model (the Crampon's
 * deuterocanonical books). They are set aside on purpose and listed at each
 * conversion; the model of VerseObs does not change.
 */
const SET_ASIDE = ['Tobit', 'Judith', 'I Maccabees', 'II Maccabees', 'Wisdom', 'Sirach', 'Baruch'];

/**
 * Model book name by id (1 to 66) and language.
 */
function getBookName(id, lang) {
  const books = lang === 'en' ? booksEn : booksFr;
  const book = books.find((b) => Number(b.id) === id);
  if (!book) throw new Error(`no book ${id} in the VerseObs model`);
  return book.name;
}

/**
 * Identify each source book by its name.
 * Returns { byId: { [id]: rawBook }, excluded: [names, in source order] };
 * throws one error listing every unknown, doubled or missing book.
 */
function identifyBooks(rawBooks) {
  const byId = {};
  const excluded = [];
  const problems = [];
  rawBooks.forEach((rawBook, i) => {
    const name = String((rawBook && rawBook.name) || '').trim();
    if (Object.prototype.hasOwnProperty.call(SOURCE_BOOK_IDS, name)) {
      const id = SOURCE_BOOK_IDS[name];
      if (byId[id]) problems.push(`book « ${name} » appears twice (positions ${byId[id].position} and ${i + 1})`);
      else byId[id] = { position: i + 1, rawBook };
    } else if (SET_ASIDE.includes(name)) {
      if (excluded.includes(name)) problems.push(`book « ${name} » (set aside) appears twice (second at position ${i + 1})`);
      else excluded.push(name);
    } else {
      problems.push(`unknown book name « ${name} » at position ${i + 1}`);
    }
  });
  const ids = Object.values(SOURCE_BOOK_IDS);
  for (const [name, id] of Object.entries(SOURCE_BOOK_IDS)) {
    if (!byId[id]) problems.push(`book « ${name} » (${id}) is missing`);
  }
  if (problems.length) throw new Error(problems.join('; '));
  const result = {};
  for (const id of ids) result[id] = byId[id].rawBook;
  return { byId: result, excluded };
}

/**
 * Convert scrollmapper JSON data to VerseObs format.
 * Scrollmapper format: { translation, books: [ { name, chapters: [ { chapter, verses: [ { verse, text } ] } ] } ] }
 * VerseObs format: { meta, books: [ { id, name, chapters: [ { chapter, verses: [ { verse, text } ] } ] } ] }
 * Returns { bible, excluded }: the VerseObs Bible (books 1 to 66, in order)
 * and the names of the source books set aside.
 */
function convertScrollmapper(rawData, versionInfo) {
  const { id, name, abbr, lang } = versionInfo;
  const { byId, excluded } = identifyBooks(rawData.books || []);

  const books = [];
  for (let bookId = 1; bookId <= 66; bookId++) {
    const rawBook = byId[bookId];
    // Chapters are already in the right format
    const chapters = (rawBook.chapters || []).map((ch) => {
      return {
        chapter: ch.chapter,
        verses: (ch.verses || []).map((v) => ({
          verse: v.verse,
          text: (v.text || '').trim()
        }))
      };
    });
    books.push({ id: bookId, name: getBookName(bookId, lang), chapters });
  }

  return {
    bible: {
      meta: { id, name, abbr, lang },
      books,
    },
    excluded,
  };
}

/**
 * Command line: node tools/convert_scrollmapper.js [--raw DIR] [--out DIR]
 * (defaults: tools/raw and data/bibles). Exit code 1 if a version fails:
 * its file is then left as it was.
 */
function parseArgs(argv) {
  const options = { rawDir: RAW_DIR, outDir: OUTPUT_DIR };
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--raw' || argv[i] === '--out') && argv[i + 1]) {
      options[argv[i] === '--raw' ? 'rawDir' : 'outDir'] = path.resolve(argv[++i]);
    } else {
      throw new Error(`unknown argument « ${argv[i]} » (usage: --raw DIR --out DIR)`);
    }
  }
  return options;
}

function main(options) {
  const { rawDir, outDir } = options || { rawDir: RAW_DIR, outDir: OUTPUT_DIR };
  console.log('=== Converting Scrollmapper Bibles to VerseObs format ===\n');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  let failures = 0;

  for (const version of versions) {
    const rawPath = path.join(rawDir, version.rawFile);

    if (!fs.existsSync(rawPath)) {
      console.log(`  [SKIP] ${version.abbr} - raw file not found: ${version.rawFile}`);
      continue;
    }

    console.log(`  [CONV] ${version.abbr} (${version.name}) ...`);

    try {
      const rawContent = fs.readFileSync(rawPath, 'utf8');
      const rawData = JSON.parse(rawContent);
      const { bible, excluded } = convertScrollmapper(rawData, version);

      // Write next to the target, then rename: a write cut short (disk full,
      // killed process) never leaves a half-written Bible in place. Every
      // figure is computed before the rename, which is the point where the
      // version is replaced.
      const outputPath = path.join(outDir, `${version.id}.json`);
      const tmpPath = `${outputPath}.tmp-${process.pid}`;
      const json = JSON.stringify(bible);
      const bookCount = bible.books.length;
      const verseCount = bible.books.reduce(
        (sum, b) => sum + b.chapters.reduce((s, c) => s + c.verses.length, 0),
        0
      );
      const size = (Buffer.byteLength(json, 'utf8') / 1024 / 1024).toFixed(1);
      try {
        fs.writeFileSync(tmpPath, json, 'utf8');
        fs.renameSync(tmpPath, outputPath);
      } catch (err) {
        fs.rmSync(tmpPath, { force: true });
        throw err;
      }

      console.log(`         -> ${bookCount} books, ${verseCount} verses (${size} MB) -> ${path.relative(process.cwd(), outputPath)}`);
      console.log(`         -> set aside (outside the 66 books): ${excluded.length ? excluded.join(', ') : 'none'}`);
    } catch (err) {
      failures++;
      console.error(`         -> FAILED: ${err.message}`);
    }
  }

  console.log(failures ? `\n${failures} version(s) FAILED, file(s) left unchanged.` : '\nDone!');
  return failures;
}

if (require.main === module) {
  let failures;
  try {
    failures = main(parseArgs(process.argv.slice(2)));
  } catch (err) {
    console.error(err.message);
    failures = 1;
  }
  process.exitCode = failures ? 1 : 0;
}

module.exports = { versions, SOURCE_BOOK_IDS, SET_ASIDE, identifyBooks, convertScrollmapper, main };
