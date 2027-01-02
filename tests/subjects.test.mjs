import assert from 'node:assert/strict';
import test from 'node:test';
import {detectSubjects, subjectNames} from '../extension/subjects.js';

test('each subject has a representative example and a stable, unique display name', () => {
  const examples = [
    ['How a CPU Actually Works', 'Technology'],
    ['Tomb Raider reveal at The Game Awards', 'Gaming'],
    ['How to Photograph the Milky Way', 'Photography & Videography'],
    ['A Slow Journey Through Morocco', 'Travel'],
    ['Formula 1 qualifying highlights', 'Cars & Motorsport'],
    ['The cost of an IMAX ticket', 'Movies & TV'],
    ['Who won the election?', 'News & Politics'],
    ['What would it look like to fly through Saturn’s rings?', 'Science & Education'],
    ['Do-it-yourself bathroom renovation', 'DIY & Home Improvement'],
    ['Making Better Espresso at Home', 'Food & Cooking'],
    ['Studio sessions — official audio', 'Music'],
    ['A 15-minute strength training plan', 'Sport & Fitness'],
    ['What interest rates mean for mortgages', 'Business & Finance'],
    ['We need to talk', 'Uncategorised']
  ];
  assert.deepEqual(subjectNames, examples.map(([,name]) => name));
  assert.equal(new Set(subjectNames).size,subjectNames.length);
  for (const [title, subject] of examples) {
    assert.deepEqual(detectSubjects(title, 'Sample creator'),[subject],title);
  }
});

test('a title can match several subjects without repeated labels or channel spillover', () => {
  assert.deepEqual(detectSubjects('Building a gaming PC with a new CPU and GPU', 'Cooking for Two'),
    ['Technology', 'Gaming']);
  assert.deepEqual(detectSubjects('Street photography on a Tokyo walking tour'),
    ['Photography & Videography','Travel']);
  assert.deepEqual(detectSubjects('The science behind the sound of vinyl'),
    ['Science & Education','Music']);
  assert.deepEqual(detectSubjects('My first pizza recipe', 'Linus Tech Tips'), ['Food & Cooking']);
});

test('vague titles use channel names and whole-word hints as a fallback', () => {
  assert.deepEqual(detectSubjects('This changes everything!', '@MKBHD'), ['Technology']);
  assert.deepEqual(detectSubjects('What really happened?', 'ABC News In-depth'), ['News & Politics']);
  assert.deepEqual(detectSubjects('We were wrong', 'GAMERANX'), ['Gaming']);
  assert.deepEqual(detectSubjects('One more day', 'Kara & Nate'), ['Travel']);
  assert.deepEqual(detectSubjects('This year’s favourites', 'Bon Appétit'), ['Food & Cooking']);
  assert.deepEqual(detectSubjects('What happened?', 'IGN Archives'), ['Uncategorised']);
});

test('ignore fragments, misleading near-matches, missing input and cross-field phrases', () => {
  for (const title of ['Scar tissue', 'Main Street', 'Steam and fog', 'Apple harvest', 'Design process',
    'How to save time', 'That was a close call', 'An ＡＩＲport story', '', undefined, null, 10]) {
    assert.deepEqual(detectSubjects(title),['Uncategorised'],String(title));
  }
  assert.deepEqual(detectSubjects('I bought a steam', 'Deck'),['Uncategorised']);
});

test('normalise hashtags, accents, hyphens, possessives and punctuation', () => {
  assert.deepEqual(detectSubjects('#ＰＨＯＴＯＧＲＡＰＨＹ: a beginner’s DSLR guide'),['Photography & Videography']);
  assert.deepEqual(detectSubjects('The truth about Wi-Fi 7'),['Technology']);
  assert.deepEqual(detectSubjects('How to film yourself CINEMATICALLY'),['Photography & Videography']);
  assert.deepEqual(detectSubjects('A chef’s secret ingredient'),['Food & Cooking']);
  assert.deepEqual(detectSubjects('My new 50mm F1.8 lens'),['Photography & Videography']);
});
