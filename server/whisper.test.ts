import assert from 'node:assert/strict';
import test from 'node:test';
import { bindTimelineToSegments, classifySegment } from './whisper.ts';

test('descriptions stay neutral and directions respect negation', () => {
  for (const [text, expected] of [
    ['The light looks like warm paper.', 'note'],
    ['It feels clean and soft.', 'note'],
    ['I really like this texture.', 'keep'],
    ['Use a bigger title.', 'keep'],
    ['I don’t like the spacing.', 'avoid'],
    ['Do not use shadows.', 'avoid'],
    ['This feels too busy.', 'avoid']
  ])
    assert.equal(classifySegment(text).stance, expected, text);
});

test('mixed directions preserve every word and follow reference changes', () => {
  const text = 'I love the warm colors, but don’t use the heavy shadows. The background is blue.';
  const notes = bindTimelineToSegments(
    [{ text, startMs: 0, endMs: 9000 }],
    [
      { type: 'focus', t: 0, itemId: 'one' },
      { type: 'focus', t: 3400, itemId: 'two' }
    ]
  );
  assert.equal(notes.map((n) => n.text).join(' '), text);
  assert.deepEqual(
    notes.map((n) => n.stance),
    ['keep', 'avoid', 'note']
  );
  assert.deepEqual(
    notes.map((n) => n.itemId),
    ['one', 'two', 'two']
  );
});

test('uncertainty takes precedence over embedded preferences', () => {
  for (const text of [
    "I don't know if I like it or not.",
    'I don’t know whether I want that.',
    "I'm not sure I love this.",
    'I can’t decide if we should avoid blue.',
    'Maybe I like the original better.',
    "I'm on the fence about whether to keep it."
  ])
    assert.equal(classifySegment(text).stance, 'note', text);
});

test('uncertainty stays local to the undecided clause', () => {
  const text = "I'm not sure I like the type, but keep the layout and don't use shadows.";
  const notes = bindTimelineToSegments([{ text, startMs: 0, endMs: 7000 }]);
  assert.deepEqual(
    notes.map((n) => n.stance),
    ['note', 'keep', 'avoid']
  );
  assert.equal(notes.map((n) => n.text).join(' '), text);
});
