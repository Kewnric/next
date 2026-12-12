/* A made-up day of tasks, timed from `now`, for the demo (?demo, or the
   sign-in screen's "Try the demo") and for previews. Shaped exactly like
   the feed StudySession Pro publishes (js/phone-feed.js there). */
export function demoFeed(now) {
  const M = 60000, H = 3600000;
  // Finished earlier today, even just after midnight (so "Cleared today" has them).
  const today = Math.max(new Date(now).setHours(0, 0, 0, 0) + M, now - 3 * H);
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const at = (h, m) => day.getTime() + h * H + (m || 0) * M;
  const k = id => 'demo||' + id;
  return {
    v: 1, at: now - 4 * M, demo: true,
    canvases: [{ name: 'Week plan' }, { name: 'Week plan › Errands' }],
    tasks: [
      { k: k('read'), c: 0, title: 'Read chapter 3: linked lists', card: true, pri: 2,
        subs: [{ i: 's1', t: 'Skim the summary', ok: true }, { i: 's2', t: 'Trace insertAt by hand' }, { i: 's3', t: 'Write the three examples' }],
        task: { dur: 1500, state: 'running', endsAt: now + 14 * M + 13000, startedAt: now - 10 * M - 47000, carry: true } },
      { k: k('practice'), c: 0, title: 'Practice: removeAt and cancel', card: true,
        subs: [{ i: 'p1', t: 'removeAt with a trav pointer' }, { i: 'p2', t: 'cancel: promote the waitlist' }],
        task: { dur: 1800, state: 'idle' } },
      { k: k('walk'), c: 0, title: 'Break: walk outside', task: { dur: 600, state: 'idle' } },
      { k: k('cards'), c: 0, title: 'Flashcards: pointers', card: true, task: { dur: 1200, state: 'idle' } },
      { k: k('lab'), c: 0, title: 'Submit the lab report', card: true, pri: 3, due: now + 2 * H + 10 * M, note: 'Upload the PDF to the class page, not by email.' },
      { k: k('mail'), c: 1, title: 'Email the group about the slides', card: true, due: now - 40 * M },
      { k: k('bill'), c: 1, title: 'Pay the internet bill', card: true, due: at(24 + 9) },
      { k: k('review'), c: 0, title: 'Review yesterday\'s notes', card: true, task: { dur: 1200, state: 'paused', left: 720 } },
      { k: k('desk'), c: 1, title: 'Clean the desk', card: true },
      { k: k('laundry'), c: 1, title: 'Laundry', card: true, pri: 1 },
      { k: k('gym'), c: 0, title: 'Morning workout', card: true, done: true, doneAt: today },
      { k: k('food'), c: 0, title: 'Breakfast and vitamins', card: true, done: true, doneAt: Math.max(today + M, now - 2 * H - 20 * M) },
    ],
    links: [{ f: k('read'), t: k('practice') }, { f: k('practice'), t: k('walk') }, { f: k('walk'), t: k('cards') }],
  };
}
