/*
 * VerseObs - Bible data identity (no dependencies).
 *
 * 10/12/2026: from its 17th book on, data/bibles/cra.json carried the text of
 * the wrong book (« Psaumes 5:10 » read Esther 5:10, 1 Pierre to Apocalypse
 * were missing). tools/convert_scrollmapper.js took a book's identity from its
 * position, and the Crampon source interleaves deuterocanonical books.
 *
 * Two groups:
 *  1. every local Bible: 66 books in order, the chapter count of the right
 *     book, and proper names in anchor verses that every edition shares;
 *  2. the converter: identity from the source's book name, extra books set
 *     aside and listed, a non-zero exit on an unknown, missing or doubled book.
 *     It is loaded and run from a copy in a temporary tree, with a witness
 *     file at its default output: these tests cannot rewrite data/bibles.
 *
 * Run with: npm test   (or: node tests/bibles.js)
 */
"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var ROOT = path.join(__dirname, "..");
var BIBLES = path.join(ROOT, "data", "bibles");
var CONVERTER = path.join(ROOT, "tools", "convert_scrollmapper.js");

var passed = 0,
  failed = 0;
function ok(name, cond) {
  if (cond) {
    passed++;
    console.log("  ✓ " + name);
  } else {
    failed++;
    console.log("  ✗ " + name);
  }
}
function eq(name, actual, expected) {
  ok(name + " (got " + JSON.stringify(actual) + ")", actual === expected);
}
function group(name) {
  console.log("\n" + name);
}

// Chapters per book in the 66-book model (ids 1 to 66). An edition may add
// the Greek chapters of Esther (16) and Daniel (14), or number Joel (4) and
// Malachi (3) the Hebrew way: those are the only accepted differences.
var CHAPTERS = [
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
  12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4, 28,
  16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5,
  3, 5, 1, 1, 1, 22,
];
var EDITION_CHAPTERS = { 17: [10, 16], 27: [12, 14], 29: [3, 4], 39: [3, 4] };

// The Crampon as checked book by book against its source (scrollmapper
// ba07bc991644, every chapter, verse number and text, 11/12/2026): its own
// chapter counts exactly, and the verse count of each book, so that a swap or
// a cut between two books shows even where no anchor verse looks.
// To change any of these counts (new source revision, new edition), first
// compare the new Crampon book by book with the source revision chosen
// (chapters, verse numbers and texts), then update the values from that
// comparison. Never adjust them only to make this test pass.
var CRA_EDITION_CHAPTERS = { 17: 16, 27: 14, 29: 4, 39: 3 };
var CRA_VERSES = [
  1533, 1213, 859, 1290, 959, 658, 619, 85, 811, 695, 817, 719, 943, 822, 280, 406, 275, 1079, 2529, 915,
  222, 118, 1293, 1364, 154, 1273, 531, 197, 73, 146, 21, 48, 105, 47, 56, 53, 38, 213, 55, 1071,
  678, 1151, 879, 1008, 433, 437, 256, 149, 155, 104, 95, 89, 47, 113, 83, 46, 25, 303, 108, 105,
  61, 105, 13, 15, 25, 405,
];

// A proper name that every edition, French or English, prints in that verse.
// Chosen where the numbering does not vary between editions (no Psalm titles).
var ANCHORS = [
  [1, 5, 32, /No[ée]|Noah/],
  [8, 1, 4, /Ruth/],
  [16, 1, 1, /N[ée]h[ée]mi/],
  [17, 2, 7, /Esther/],
  [18, 1, 1, /Job/],
  [20, 1, 1, /Salomon|Solomon/],
  [21, 1, 1, /David/],
  [23, 1, 1, /[EÉI]sa[ïi]e|Isaiah/],
  [24, 1, 1, /J[ée]r[ée]mi/],
  [27, 1, 6, /Daniel/],
  [28, 1, 1, /Os[ée]e|Hosea/],
  [32, 1, 1, /Jonas|Jonah/],
  [34, 1, 1, /Naho?um/],
  [40, 1, 1, /Abraham/],
  [44, 1, 1, /Th[ée]ophile|Theophilus/],
  [45, 1, 1, /Paul/i],
  [57, 1, 1, /Phil[ée]mon/],
  [59, 1, 1, /Jac?ques|James/i],
  [60, 1, 1, /Pierre|Peter/i],
  [61, 1, 1, /Pierre|Peter/i],
  [64, 1, 1, /[GC]a[ïi][ou]s/i],
  [65, 1, 1, /Jude|Judas/],
  [66, 1, 9, /Jean|John/],
];

// Versions whose source holds the New Testament only (constat of 10/12/2026,
// left unchanged): their Old Testament books are present but empty.
var NEW_TESTAMENT_ONLY = { olt: true, gen: true };

function verseText(book, chapter, verse) {
  var ch = (book.chapters || []).filter(function (c) {
    return Number(c.chapter) === chapter;
  })[0];
  var v = ch && (ch.verses || []).filter(function (x) {
    return Number(x.verse) === verse;
  })[0];
  return v ? String(v.text || "").trim() : null;
}
function hasText(book) {
  return (book.chapters || []).some(function (c) {
    return (c.verses || []).some(function (v) {
      return String(v.text || "").trim() !== "";
    });
  });
}

// ===================================================================
group("every local Bible holds the right book under each id");
var index = JSON.parse(fs.readFileSync(path.join(BIBLES, "index.json"), "utf8"));
index.versions
  .filter(function (v) {
    return v.local;
  })
  .forEach(function (version) {
    var books = JSON.parse(fs.readFileSync(path.join(BIBLES, version.file), "utf8")).books;
    var id = version.id;
    eq(id + ": books are 1 to 66, in order", books.map(function (b) {
      return Number(b.id);
    }).join(","), CHAPTERS.map(function (_, i) {
      return i + 1;
    }).join(","));
    var wrongChapters = [];
    books.forEach(function (b) {
      var n = (b.chapters || []).length,
        allowed = id === "cra" ? [CRA_EDITION_CHAPTERS[b.id] || CHAPTERS[b.id - 1]] : EDITION_CHAPTERS[b.id] || [CHAPTERS[b.id - 1]];
      if (allowed.indexOf(n) < 0) wrongChapters.push(b.id + " " + b.name + ": " + n);
    });
    eq(id + ": each book has its own chapter count", wrongChapters.join("; "), "");
    if (id === "cra") {
      var wrongVerses = [];
      books.forEach(function (b) {
        var n = (b.chapters || []).reduce(function (s, c) {
          return s + (c.verses || []).length;
        }, 0);
        if (n !== CRA_VERSES[b.id - 1]) wrongVerses.push(b.id + " " + b.name + ": " + n + " (expected " + CRA_VERSES[b.id - 1] + ")");
      });
      eq("cra: each book has the verse count checked against its source", wrongVerses.join("; "), "");
    }
    var emptyBooks = books.filter(function (b) {
      return !hasText(b) && !(NEW_TESTAMENT_ONLY[id] && b.id <= 39);
    });
    eq(id + ": every book has text", emptyBooks.map(function (b) {
      return b.id + " " + b.name;
    }).join("; "), "");
    var emptyChapters = [];
    books.forEach(function (b) {
      (b.chapters || []).forEach(function (c) {
        if (!(c.verses || []).length) emptyChapters.push(b.id + " " + b.name + " " + c.chapter);
      });
    });
    eq(id + ": every chapter has verses", emptyChapters.join("; "), "");
    var wrongAnchors = [];
    ANCHORS.forEach(function (a) {
      var book = books.filter(function (b) {
        return Number(b.id) === a[0];
      })[0];
      var text = book ? verseText(book, a[1], a[2]) : null;
      if (text === "" && NEW_TESTAMENT_ONLY[id]) return; // empty in the source itself
      if (text === null || !a[3].test(text))
        wrongAnchors.push((book ? book.name : a[0]) + " " + a[1] + ":" + a[2] + " = " + JSON.stringify(text && text.slice(0, 60)));
    });
    eq(id + ": anchor verses name the right people", wrongAnchors.join("; "), "");
  });

// ===================================================================
group("convert_scrollmapper: a book's identity comes from its source name");

// The 66 names as the scrollmapper sources print them, plus the Crampon's
// deuterocanonical books at their place in that source.
var SOURCE_66 = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth",
  "I Samuel", "II Samuel", "I Kings", "II Kings", "I Chronicles", "II Chronicles", "Ezra",
  "Nehemiah", "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon",
  "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
  "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah",
  "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "I Corinthians",
  "II Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "I Thessalonians",
  "II Thessalonians", "I Timothy", "II Timothy", "Titus", "Philemon", "Hebrews", "James",
  "I Peter", "II Peter", "I John", "II John", "III John", "Jude", "Revelation of John",
];
function crampon(names) {
  return {
    translation: "test",
    books: names.map(function (name) {
      return { name: name, chapters: [{ chapter: 1, verses: [{ verse: 1, text: " " + name + " 1:1 " }] }] };
    }),
  };
}
var CRAMPON_ORDER = SOURCE_66.slice(0, 16)
  .concat(["Tobit", "Judith", "Esther", "I Maccabees", "II Maccabees", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon", "Wisdom", "Sirach", "Isaiah", "Jeremiah", "Lamentations", "Baruch"])
  .concat(SOURCE_66.slice(25));
var CRA = { rawFile: "FreCrampon.json", id: "cra", name: "Crampon 1923", abbr: "CRA", lang: "fr" };

// Every file of data/bibles, by SHA-256, before the converter is loaded: the
// converter tests must leave the repository's Bibles untouched (an old
// converter ran its conversion as soon as it was required).
function snapshot(dir) {
  return fs.readdirSync(dir).sort().map(function (f) {
    return f + " " + require("crypto").createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex");
  }).join("\n");
}
var BIBLES_BEFORE = snapshot(BIBLES);

// The converter is loaded and run from a temporary tree, never from the
// repository: a copy of it with its book tables (data/books), a raw source
// where it reads by default (tools/raw) and a witness file where it writes by
// default (data/bibles). A converter that converts when loaded can then only
// overwrite the witness, and the test says so; the repository's Bibles are
// out of its reach. Removed when the process exits.
var TREE = fs.mkdtempSync(path.join(os.tmpdir(), "verseobs-convert-"));
process.on("exit", function () {
  fs.rmSync(TREE, { recursive: true, force: true });
});
var TREE_CONVERTER = path.join(TREE, "tools", "convert_scrollmapper.js");
var TREE_DEFAULT_OUT = path.join(TREE, "data", "bibles");
var WITNESS = "witness: nothing may be written here\n";
fs.mkdirSync(path.join(TREE, "tools", "raw"), { recursive: true });
fs.mkdirSync(TREE_DEFAULT_OUT, { recursive: true });
fs.cpSync(path.join(ROOT, "data", "books"), path.join(TREE, "data", "books"), { recursive: true });
fs.copyFileSync(CONVERTER, TREE_CONVERTER);
fs.writeFileSync(path.join(TREE, "tools", "raw", "FreCrampon.json"), JSON.stringify(crampon(CRAMPON_ORDER)));
fs.writeFileSync(path.join(TREE_DEFAULT_OUT, "cra.json"), WITNESS);
function witnessUntouched() {
  return fs.readdirSync(TREE_DEFAULT_OUT).join(",") === "cra.json" && fs.readFileSync(path.join(TREE_DEFAULT_OUT, "cra.json"), "utf8") === WITNESS;
}

var converter = null;
try {
  converter = require(TREE_CONVERTER);
} catch (e) {
  console.log("  (require failed: " + e.message + ")");
}
eq("the converter exports convertScrollmapper", converter && typeof converter.convertScrollmapper, "function");
eq("…and main, run only from the command line (require converts nothing)", typeof (converter && converter.main), "function");
eq("…loading it wrote nothing: the witness at its default output is untouched", witnessUntouched(), true);

// The 66 ids in order, then the text of each: an incomplete output
// (books: []) fails as surely as a book under the wrong id.
var IDS_1_TO_66 = SOURCE_66.map(function (_, i) {
  return i + 1;
}).join(",");
function idList(books) {
  return books.map(function (b) {
    return b.id;
  }).join(",");
}
function idsNotHoldingTheirBook(books) {
  return SOURCE_66.map(function (name, i) {
    var b = books.filter(function (x) {
      return x.id === i + 1;
    })[0];
    return b && verseText(b, 1, 1) === name + " 1:1" ? null : i + 1;
  }).filter(function (id) {
    return id !== null;
  }).join(",");
}

if (converter && typeof converter.convertScrollmapper === "function") {
  var result = null;
  try {
    result = converter.convertScrollmapper(crampon(CRAMPON_ORDER), CRA);
  } catch (e) {
    console.log("  (conversion threw: " + e.message + ")");
  }
  var out = (result && result.bible && result.bible.books) || [];
  var byId = {};
  out.forEach(function (b) {
    byId[b.id] = b;
  });
  eq("73 source books → 66 books, ids 1 to 66", idList(out), IDS_1_TO_66);
  eq("…and each of the 66 ids holds its own source book", idsNotHoldingTheirBook(out), "");
  [
    [17, "Esther", "Esther 1:1"],
    [18, "Job", "Job 1:1"],
    [19, "Psaumes", "Psalms 1:1"],
    [27, "Daniel", "Daniel 1:1"],
    [60, "1 Pierre", "I Peter 1:1"],
    [61, "2 Pierre", "II Peter 1:1"],
    [62, "1 Jean", "I John 1:1"],
    [64, "3 Jean", "III John 1:1"],
    [65, "Jude", "Jude 1:1"],
    [66, "Apocalypse", "Revelation of John 1:1"],
  ].forEach(function (c) {
    var b = byId[c[0]];
    eq(c[1] + " (" + c[0] + ") holds the source's « " + c[2].replace(/ 1:1$/, "") + " »", b && b.name + " | " + verseText(b, 1, 1), c[1] + " | " + c[2]);
  });
  eq("the books outside the 66 are set aside and listed, in source order", JSON.stringify(result && result.excluded), JSON.stringify(["Tobit", "Judith", "I Maccabees", "II Maccabees", "Wisdom", "Sirach", "Baruch"]));
  eq("the output keeps the VerseObs shape { meta, books }", JSON.stringify(Object.keys((result && result.bible) || {})), JSON.stringify(["meta", "books"]));

  // The same 73 books in reverse order: only an identity taken from the name
  // passes (setting the 7 extra books aside, then numbering by position, fails).
  var reversed = null;
  try {
    reversed = converter.convertScrollmapper(crampon(CRAMPON_ORDER.slice().reverse()), CRA);
  } catch (e) {
    console.log("  (conversion threw: " + e.message + ")");
  }
  var reversedBooks = (reversed && reversed.bible && reversed.bible.books) || [];
  eq("73 books in another order: 66 books, ids 1 to 66", reversed ? idList(reversedBooks) : "conversion failed", IDS_1_TO_66);
  eq("73 books in another order: each of the 66 ids holds its own book", reversed ? idsNotHoldingTheirBook(reversedBooks) : "conversion failed", "");

  var en = converter.convertScrollmapper(crampon(SOURCE_66), { rawFile: "KJV.json", id: "kjv", name: "King James Version", abbr: "KJV", lang: "en" });
  eq("an English source takes the English model names", (en.bible.books[65] || {}).name, "Revelation");
  eq("…and sets nothing aside", JSON.stringify(en.excluded), "[]");

  function throws(label, names, pattern) {
    var message = null;
    try {
      converter.convertScrollmapper(crampon(names), CRA);
    } catch (e) {
      message = e.message;
    }
    ok(label + " (got " + JSON.stringify(message) + ")", message !== null && pattern.test(message));
  }
  throws("an unknown book name stops the conversion and names it", SOURCE_66.concat(["Book of Enoch"]), /Book of Enoch/);
  throws("a missing book stops the conversion and names it", SOURCE_66.filter(function (n) {
    return n !== "Jude";
  }), /Jude/);
  throws("a doubled book stops the conversion and names it", SOURCE_66.slice(0, 18).concat(["Job"], SOURCE_66.slice(18)), /Job/);
  throws("a New Testament-only source (27 books) stops the conversion", SOURCE_66.slice(39), /Genesis/);
  throws("a name in another case (« psalms ») is unknown, not guessed", SOURCE_66.map(function (n) {
    return n === "Psalms" ? "psalms" : n;
  }), /psalms/);
  throws("a set-aside book twice stops the conversion and names it", CRAMPON_ORDER.concat(["Tobit"]), /Tobit/);
}

// ===================================================================
group("convert_scrollmapper on the command line");
(function () {
  // In the temporary tree too: the copy is run, with --raw and --out of its own.
  var tmp = fs.mkdtempSync(path.join(TREE, "cli-"));
  var raw = path.join(tmp, "raw"),
    outDir = path.join(tmp, "out");
  fs.mkdirSync(raw);
  fs.mkdirSync(outDir);
  function run(nodeArgs) {
    return childProcess.spawnSync(process.execPath, (nodeArgs || []).concat([TREE_CONVERTER, "--raw", raw, "--out", outDir]), { encoding: "utf8" });
  }
  function clean(dir) {
    fs.readdirSync(dir).forEach(function (f) {
      fs.rmSync(path.join(dir, f), { force: true });
    });
  }
  try {
    fs.writeFileSync(path.join(raw, "FreCrampon.json"), JSON.stringify(crampon(CRAMPON_ORDER)));
    var good = run();
    eq("a valid source: exit code 0", good.status, 0);
    ok("…lists the books set aside", /Tobit/.test(good.stdout) && /Baruch/.test(good.stdout));
    var written = fs.existsSync(path.join(outDir, "cra.json")) ? JSON.parse(fs.readFileSync(path.join(outDir, "cra.json"), "utf8")) : null;
    eq("…writes cra.json with 66 books", written && written.books.length, 66);
    eq("…into --out, with the source's text", written && written.books[65] && written.books[65].chapters[0].verses[0].text, "Revelation of John 1:1");

    fs.rmSync(path.join(outDir, "cra.json"), { force: true });
    fs.writeFileSync(path.join(raw, "FreCrampon.json"), JSON.stringify(crampon(SOURCE_66.concat(["Book of Enoch"]))));
    var bad = run();
    eq("an unknown book: exit code 1", bad.status, 1);
    ok("…says which book", /Book of Enoch/.test(bad.stderr + bad.stdout));
    eq("…and writes no file", fs.existsSync(path.join(outDir, "cra.json")), false);

    // Several versions, the middle one broken: the others are written, the
    // broken one keeps its previous file, and the run exits non-zero.
    clean(raw);
    clean(outDir);
    fs.writeFileSync(path.join(raw, "FreBDM1744.json"), JSON.stringify(crampon(SOURCE_66)));
    fs.writeFileSync(path.join(raw, "FreCrampon.json"), "{ not json");
    fs.writeFileSync(path.join(raw, "KJV.json"), JSON.stringify(crampon(SOURCE_66)));
    fs.writeFileSync(path.join(outDir, "cra.json"), "previous");
    var middle = run();
    eq("a version failing mid-run: exit code 1", middle.status, 1);
    eq("…its previous file is kept", fs.readFileSync(path.join(outDir, "cra.json"), "utf8"), "previous");
    eq("…the versions before and after it are written", ["mar.json", "kjv.json"].filter(function (f) {
      return fs.existsSync(path.join(outDir, f)) && JSON.parse(fs.readFileSync(path.join(outDir, f), "utf8")).books.length === 66;
    }).join(","), "mar.json,kjv.json");

    // A write cut short (disk full, simulated: half the data, then ENOSPC)
    // must leave the previous file whole and no temporary file behind.
    clean(raw);
    clean(outDir);
    fs.writeFileSync(path.join(raw, "FreCrampon.json"), JSON.stringify(crampon(CRAMPON_ORDER)));
    fs.writeFileSync(path.join(outDir, "cra.json"), "previous");
    var cut = path.join(tmp, "cut-write.js");
    fs.writeFileSync(cut, 'var fs = require("fs"), w = fs.writeFileSync;\n' +
      'fs.writeFileSync = function (p, d) {\n' +
      '  if (String(p).indexOf("cra.json") >= 0) {\n' +
      '    w.call(fs, p, String(d).slice(0, String(d).length >> 1));\n' +
      '    var e = new Error("ENOSPC: no space left on device (simulated)"); e.code = "ENOSPC"; throw e;\n' +
      '  }\n' +
      '  return w.apply(fs, arguments);\n' +
      '};\n');
    var cutRun = run(["-r", cut]);
    eq("a write cut short: exit code 1", cutRun.status, 1);
    eq("…the previous file is kept whole", fs.readFileSync(path.join(outDir, "cra.json"), "utf8"), "previous");
    eq("…and no temporary file is left", fs.readdirSync(outDir).join(","), "cra.json");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
eq("the converter's default output still holds only the untouched witness", witnessUntouched(), true);
eq("the converter tests left data/bibles untouched (every file, SHA-256)", snapshot(BIBLES) === BIBLES_BEFORE, true);

// ===================================================================
console.log(
  "\n" +
    (failed === 0 ? "✓ ALL PASSED" : "✗ FAILURES") +
    " — " +
    passed +
    " passed, " +
    failed +
    " failed.",
);
process.exit(failed === 0 ? 0 : 1);
