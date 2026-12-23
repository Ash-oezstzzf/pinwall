import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { BoardModel, LIMITS, LOCAL, seedSample } from './board-model';

function board(template: 'retro' | 'kanban' = 'retro') {
  const doc = new Y.Doc();
  const model = new BoardModel(doc);
  model.initialize('Sprint 12', template);
  return { doc, model };
}

/** Two replicas that start from the same state and then diverge offline. */
function forked() {
  const a = board();
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(a.doc));
  return { a: a.model, b: new BoardModel(doc) };
}

const merge = (x: BoardModel, y: BoardModel) => {
  Y.applyUpdate(y.doc, Y.encodeStateAsUpdate(x.doc));
  Y.applyUpdate(x.doc, Y.encodeStateAsUpdate(y.doc));
};

describe('BoardModel', () => {
  it('creates the template columns in order', () => {
    const { model } = board();
    const view = model.view('me');
    expect(view.title).toBe('Sprint 12');
    expect(view.columns.map((c) => c.title)).toEqual(['Went well', 'To improve', 'Action items']);
  });

  it('adds notes to the top of a column and trims input', () => {
    const { model } = board();
    const col = model.view('me').columns[0].id;
    model.addCard(col, '  first  ', 'sun', 'Ana');
    model.addCard(col, 'second', 'rose', 'Ben');
    const cards = model.view('me').columns[0].cards;
    expect(cards.map((c) => c.text)).toEqual(['second', 'first']);
    expect(cards[0]).toMatchObject({ color: 'rose', author: 'Ben', votes: 0 });
  });

  it('rejects empty notes and enforces the text limit', () => {
    const { model } = board();
    const col = model.view('me').columns[0].id;
    expect(model.addCard(col, '   ', 'sun', 'Ana')).toBeNull();
    model.addCard(col, 'x'.repeat(LIMITS.text + 50), 'sun', 'Ana');
    expect(model.view('me').columns[0].cards[0].text.length).toBe(LIMITS.text);
  });

  it('moves a note to an index in another column', () => {
    const { model } = board();
    const [a, b] = model.view('me').columns.map((c) => c.id);
    const one = model.addCard(b, 'one', 'sun', 'x')!;
    model.addCard(b, 'two', 'sun', 'x');
    const moved = model.addCard(a, 'moved', 'sun', 'x')!;
    // b is now [two, one]; drop "moved" between them.
    model.moveCard(moved, b, 1);
    expect(model.view('me').columns[1].cards.map((c) => c.text)).toEqual(['two', 'moved', 'one']);
    model.moveCard(one, b, 0);
    expect(model.view('me').columns[1].cards.map((c) => c.text)).toEqual(['one', 'two', 'moved']);
    expect(model.view('me').columns[0].cards).toEqual([]);
  });

  it('counts one vote per person and lets them take it back', () => {
    const { model } = board();
    const id = model.addCard(model.view('me').columns[0].id, 'idea', 'sun', 'x')!;
    model.toggleVote(id, 'me');
    model.toggleVote(id, 'you');
    expect(model.view('me').columns[0].cards[0]).toMatchObject({ votes: 2, votedByMe: true });
    model.toggleVote(id, 'me');
    expect(model.view('me').columns[0].cards[0]).toMatchObject({ votes: 1, votedByMe: false });
  });

  it('sorts by votes when asked, keeping manual order for ties', () => {
    const { model } = board();
    const col = model.view('me').columns[0].id;
    const low = model.addCard(col, 'low', 'sun', 'x')!;
    const high = model.addCard(col, 'high', 'sun', 'x')!;
    model.addCard(col, 'none', 'sun', 'x');
    model.toggleVote(high, 'a');
    model.toggleVote(high, 'b');
    model.toggleVote(low, 'a');
    expect(model.view('me', 'votes').columns[0].cards.map((c) => c.text)).toEqual([
      'high',
      'low',
      'none',
    ]);
    expect(model.view('me', 'manual').columns[0].cards.map((c) => c.text)).toEqual([
      'none',
      'high',
      'low',
    ]);
  });

  it('removes a column with its notes', () => {
    const { model } = board();
    const col = model.view('me').columns[1].id;
    model.addCard(col, 'gone', 'sun', 'x');
    model.removeColumn(col);
    const view = model.view('me');
    expect(view.columns).toHaveLength(2);
    expect(view.cardCount).toBe(0);
  });

  it('exports Markdown with votes and multi-line notes', () => {
    const { model } = board('kanban');
    const col = model.view('me').columns[0].id;
    const id = model.addCard(col, 'Write docs\nwith examples', 'sun', 'x')!;
    model.toggleVote(id, 'a');
    expect(model.toMarkdown('')).toContain('## To do\n\n- Write docs (1 vote)\n  with examples');
    expect(model.toMarkdown('')).toContain('## Done\n\n_No notes_');
  });

  it('ignores malformed data from a peer instead of failing', () => {
    const { model } = board();
    model.doc.transact(() => {
      model.cards.set('bad1', new Y.Map()); // no column, no text
      const bad = new Y.Map<unknown>();
      bad.set('column', 'missing-column');
      bad.set('text', new Y.Text('orphan'));
      model.cards.set('bad2', bad);
    });
    expect(model.view('me').cardCount).toBe(0);
  });

  it('seeds the sample board', () => {
    const { model } = board();
    seedSample(model, 'Demo');
    expect(model.view('me').cardCount).toBe(7);
  });
});

describe('concurrent edits (CRDT merge)', () => {
  it('keeps notes added on two devices while offline', () => {
    const { a, b } = forked();
    const col = a.view('x').columns[0].id;
    a.addCard(col, 'from A', 'sun', 'A');
    b.addCard(col, 'from B', 'sky', 'B');
    merge(a, b);
    const texts = (m: BoardModel) =>
      m
        .view('x')
        .columns[0].cards.map((c) => c.text)
        .sort();
    expect(texts(a)).toEqual(['from A', 'from B']);
    expect(a.view('x')).toEqual(b.view('x'));
  });

  it('merges two people typing in the same note', () => {
    const { a, b } = forked();
    const id = a.addCard(a.view('x').columns[0].id, 'Ship it', 'sun', 'A')!;
    merge(a, b);
    a.textOf(id)!.insert(0, 'Please ');
    b.textOf(id)!.insert(7, ' today');
    merge(a, b);
    expect(a.textOf(id)!.toString()).toBe('Please Ship it today');
    expect(b.textOf(id)!.toString()).toBe('Please Ship it today');
  });

  it('agrees on one place when two people move the same note', () => {
    const { a, b } = forked();
    const [c1, c2, c3] = a.view('x').columns.map((c) => c.id);
    const id = a.addCard(c1, 'contested', 'sun', 'A')!;
    merge(a, b);
    a.moveCard(id, c2, 0);
    b.moveCard(id, c3, 0);
    merge(a, b);
    const where = (m: BoardModel) => m.view('x').columns.find((c) => c.cards.length)!.id;
    expect(where(a)).toBe(where(b));
    expect(a.view('x').cardCount).toBe(1);
  });

  it('counts votes cast on different devices', () => {
    const { a, b } = forked();
    const id = a.addCard(a.view('x').columns[0].id, 'vote me', 'sun', 'A')!;
    merge(a, b);
    a.toggleVote(id, 'ana');
    b.toggleVote(id, 'ben');
    merge(a, b);
    expect(a.view('ana').columns[0].cards[0]).toMatchObject({ votes: 2, votedByMe: true });
  });

  describe('reveal mode', () => {
    it("hides other people's notes, text and author, until someone reveals them", () => {
      const { a, b } = forked();
      const col = a.view('ana').columns[0].id;
      a.setHidden(true);
      a.addCard(col, 'Ana wrote this', 'sun', 'Ana', 'ana');
      b.addCard(col, 'Ben wrote this', 'rose', 'Ben', 'ben');
      merge(a, b);

      const seenByAna = a.view('ana');
      expect(seenByAna.hidden).toBe(true);
      const cards = seenByAna.columns[0].cards;
      expect(cards.find((c) => c.mine)).toMatchObject({
        text: 'Ana wrote this',
        author: 'Ana',
        concealed: false,
      });
      expect(cards.find((c) => !c.mine)).toMatchObject({ text: '', author: '', concealed: true });
      expect(b.view('ben').columns[0].cards.find((c) => c.concealed)?.id).toBe(
        cards.find((c) => c.mine)?.id,
      );

      b.setHidden(false);
      merge(a, b);
      const revealed = a.view('ana');
      expect(revealed.hidden).toBe(false);
      expect(revealed.columns[0].cards.map((c) => c.text).sort()).toEqual([
        'Ana wrote this',
        'Ben wrote this',
      ]);
      expect(revealed.columns[0].cards.every((c) => !c.concealed)).toBe(true);
    });

    it('keeps hidden notes out of the Markdown export', () => {
      const { model } = board();
      const col = model.view('ana').columns[0].id;
      model.addCard(col, 'Mine', 'sun', 'Ana', 'ana');
      model.addCard(col, 'Secret plan', 'sun', 'Ben', 'ben');
      model.setHidden(true);
      const markdown = model.toMarkdown('ana');
      expect(markdown).toContain('- Mine');
      expect(markdown).not.toContain('Secret plan');
      expect(markdown).toContain('_Hidden until the notes are revealed_');
    });

    it("treats a viewer with no id and notes with no author id as someone else's", () => {
      const { model } = board();
      const col = model.view('').columns[0].id;
      model.addCard(col, 'Old note', 'sun', 'Ana');
      model.setHidden(true);
      expect(model.view('').columns[0].cards[0]).toMatchObject({ mine: false, concealed: true });
      expect(model.view('ana').columns[0].cards[0]).toMatchObject({ mine: false, concealed: true });
    });
  });
  describe('retro timer', () => {
    const MIN = 60_000;

    it('reaches every peer as the same end time, without being an undo step', () => {
      const { a, b } = forked();
      a.startTimer(5 * MIN, 1_000_000);
      merge(a, b);
      expect(b.view('ben').timer).toEqual({ endsAt: 1_000_000 + 5 * MIN, duration: 5 * MIN });

      const undo = new Y.UndoManager([a.meta], { trackedOrigins: new Set([LOCAL]) });
      a.extendTimer(MIN, 1_000_000);
      expect(undo.undoStack).toHaveLength(0);
      expect(a.timer()).toEqual({ endsAt: 1_000_000 + 6 * MIN, duration: 6 * MIN });

      merge(a, b);
      b.clearTimer();
      merge(a, b);
      expect(a.view('ana').timer).toBeNull();
    });

    it('keeps the countdown when one person adds time while another stops it', () => {
      const { a, b } = forked();
      a.startTimer(5 * MIN, 0);
      merge(a, b);
      a.extendTimer(MIN, MIN);
      b.clearTimer();
      merge(a, b);
      expect(a.timer()).toEqual(b.timer());
      expect(a.timer()?.endsAt).toBe(6 * MIN);
    });

    it('restarts a finished timer with just the extra time, and caps every timer at an hour', () => {
      const { model } = board();
      model.startTimer(3 * MIN, 0);
      model.extendTimer(MIN, 10 * MIN);
      expect(model.timer()).toEqual({ endsAt: 11 * MIN, duration: MIN });

      model.startTimer(5 * 60 * MIN, 0);
      expect(model.timer()?.duration).toBe(LIMITS.timerMs);
      model.extendTimer(30 * MIN, 0);
      expect(model.timer()?.endsAt).toBe(LIMITS.timerMs);
    });

    it('ignores a malformed timer from a peer', () => {
      const { model } = board();
      const bad = new Y.Map<unknown>();
      bad.set('endsAt', 'soon');
      bad.set('duration', 5);
      model.meta.set('timer', bad);
      expect(model.view('ana').timer).toBeNull();
      model.meta.set('timer', 42);
      expect(model.timer()).toBeNull();
    });
  });
});

describe('data written by a peer that does not run this code', () => {
  const rawCard = (column: unknown, text: unknown, extra: Record<string, unknown> = {}) => {
    const card = new Y.Map<unknown>();
    card.set('column', column);
    card.set('pos', 1);
    card.set('text', text);
    for (const [k, v] of Object.entries(extra)) card.set(k, v);
    return card;
  };

  it('skips notes and columns whose ids or fields have the wrong shape', () => {
    const { model } = board();
    const col = model.view('me').columns[0].id;
    model.cards.set('<img src=x>', rawCard(col, new Y.Text('bad id')));
    model.cards.set('n0teWithZero', rawCard(col, new Y.Text('0 is not base58')));
    model.cards.set('goodK1', rawCard(col, 'plain string, not Y.Text'));
    model.cards.set('goodK2', rawCard(42, new Y.Text('column is not a string')));
    model.cards.set('goodK3', rawCard('noSuchColumn', new Y.Text('column does not exist')));
    model.cards.set('goodK4', 'not a map' as never);
    const badColumn = new Y.Map<unknown>();
    badColumn.set('title', 'Injected');
    model.columns.set('../../etc', badColumn);
    const good = rawCard(col, new Y.Text('fine'), {
      color: 'neon',
      author: 7,
      createdAt: 'yesterday',
    });
    model.cards.set('goodK5', good);

    const view = model.view('me');
    expect(view.columns.map((c) => c.title)).not.toContain('Injected');
    expect(view.cardCount).toBe(1);
    expect(view.columns[0].cards[0]).toMatchObject({
      id: 'goodK5',
      text: 'fine',
      color: 'sun',
      author: '',
      createdAt: 0,
    });
  });

  it('clips long text, titles and names', () => {
    const { model } = board();
    const col = model.view('me').columns[0].id;
    model.meta.set('title', 'T'.repeat(10_000));
    model.cards.set(
      'bigNote',
      rawCard(col, new Y.Text('x'.repeat(100_000)), { author: 'A'.repeat(500) }),
    );
    const view = model.view('me');
    expect(view.title.length).toBe(LIMITS.title);
    expect(view.columns[0].cards[0].text.length).toBe(LIMITS.text * 2);
    expect(view.columns[0].cards[0].author.length).toBe(40);
  });

  it('shows at most the column and note limits, the same oldest notes on every peer', () => {
    const { model, doc } = board();
    const col = model.view('me').columns[0].id;
    doc.transact(() => {
      for (let i = 0; i < 20; i++) {
        const c = new Y.Map<unknown>();
        c.set('title', `Extra ${i}`);
        c.set('pos', 100 + i);
        model.columns.set(`extra${i + 1}`.replace(/0/g, 'z'), c);
      }
      for (let i = 0; i < LIMITS.cards + 100; i++) {
        model.cards.set(
          `many${i}`.replace(/0/g, 'z'),
          rawCard(col, new Y.Text(`n${i}`), { createdAt: i }),
        );
      }
    });
    const view = model.view('me');
    expect(view.columns.length).toBe(LIMITS.columns);
    expect(view.cardCount).toBe(LIMITS.cards);
    const texts = view.columns[0].cards.map((c) => c.text);
    expect(texts).toContain('n0');
    expect(texts).not.toContain(`n${LIMITS.cards}`);

    const copy = new BoardModel(new Y.Doc());
    Y.applyUpdate(copy.doc, Y.encodeStateAsUpdate(doc));
    expect(copy.view('me')).toEqual(view);
  });
});
