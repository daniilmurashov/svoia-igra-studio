'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validatePack } = require('../electron/engine.cjs');

const ROOT = path.join(__dirname, '..');
const DEFAULT_PACKS = [
  ['family-evening.json', 'Семейная игра — большая премьера'],
  ['world-journey.json', 'Большая кругосветка'],
  ['culture-premiere.json', 'Большая культурная премьера'],
];

const readPack = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'packs', file), 'utf8'));

test('three complete Russian default packs are bundled and valid', () => {
  assert.equal(DEFAULT_PACKS.length, 3);
  for (const [file, expectedTitle] of DEFAULT_PACKS) {
    const pack = readPack(file);
    assert.equal(pack.title, expectedTitle, `${file} has the expected title`);
    assert.deepEqual(validatePack(pack), [], `${file} passes the engine validator`);
    assert.equal(pack.rounds.length, 3, `${file} has three main rounds`);
    assert.ok(pack.rounds.every((round) => round.themes.length === 6), `${file} has six themes per round`);
    assert.equal(pack.rounds.reduce((n, round) => n + round.themes.reduce((m, theme) => m + theme.questions.length, 0), 0), 90,
      `${file} has 90 main questions`);
    assert.equal(pack.final.themes.length, 7, `${file} has seven final themes`);
    assert.equal(pack.tieBreak.questions.length, 5, `${file} has five tie-break questions`);
  }
});

test('the two new packs have complete question text and explanations', () => {
  for (const file of ['world-journey.json', 'culture-premiere.json']) {
    const pack = readPack(file);
    for (const round of pack.rounds) {
      for (const theme of round.themes) {
        for (const question of theme.questions) {
          assert.ok(question.prompt.trim(), `${file}: ${theme.name} has question text`);
          assert.ok(question.answer.trim(), `${file}: ${theme.name} has an answer`);
          assert.ok(question.explanation?.trim(), `${file}: ${theme.name} has an explanation`);
        }
      }
    }
    for (const theme of pack.final.themes) {
      assert.ok(theme.prompt.trim() && theme.answer.trim() && theme.explanation?.trim(), `${file}: final themes are complete`);
    }
  }
});

test('every bundled media reference in the new packs resolves to an asset', () => {
  for (const file of ['world-journey.json', 'culture-premiere.json']) {
    const pack = readPack(file);
    const questions = [
      ...pack.rounds.flatMap((round) => round.themes.flatMap((theme) => theme.questions)),
      ...pack.final.themes,
      ...pack.tieBreak.questions,
    ];
    for (const question of questions) {
      for (const field of ['image', 'audio', 'video']) {
        const media = question[field];
        if (!media || !media.startsWith('/media/')) continue;
        const asset = path.join(ROOT, 'public', media.replace(/^\//, ''));
        assert.ok(fs.existsSync(asset), `${file}: missing ${media}`);
      }
    }
  }
});

test('mixed-bag pack is complete, valid and varied', () => {
  const pack = readPack('mixed-bag.json');
  assert.deepEqual(validatePack(pack), []);
  assert.equal(pack.rounds.length, 3);
  assert.ok(pack.rounds.every((r) => r.themes.length === 6 && r.themes.every((t) => t.questions.length === 5)));
  assert.equal(pack.final.themes.length, 7);
  assert.equal(pack.tieBreak.questions.length, 5);
  const names = pack.rounds.flatMap((r) => r.themes.map((t) => t.name));
  assert.equal(new Set(names).size, 18, 'all 18 theme names are different');
  const all = pack.rounds.flatMap((r) => r.themes.flatMap((t) => t.questions));
  assert.equal(new Set(all.map((q) => q.prompt)).size, 90, 'no duplicate questions');
  for (const q of all.filter((x) => x.kind === 'fifty_fifty')) assert.ok(q.choices.includes(q.answer));
  for (const q of all.filter((x) => x.kind === 'cat')) assert.ok(q.catTheme);
});
