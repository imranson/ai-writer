import type { WriterDocument } from './types';

export const sampleDocument: WriterDocument = {
  id: 'welcome',
  title: 'The quiet power of deep work',
  format: 'article',
  style: 'editorial',
  brief: 'An insightful article about why deep, focused work matters in an age of constant distraction. Include practical ideas the reader can apply.',
  pageLimit: 4,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  css: `.document { font-family: Georgia, 'Times New Roman', serif; color: #292824; background: #fffefb; }
.document h1 { font-size: 2.75rem; line-height: 1.08; font-weight: 400; letter-spacing: -0.035em; margin: 0 0 1rem; }
.document .eyebrow { font-family: Arial, sans-serif; font-size: .66rem; letter-spacing: .18em; text-transform: uppercase; color: #9a5b48; margin-bottom: 1.5rem; }
.document .dek { font-size: 1.07rem; line-height: 1.65; color: #706d65; margin: 0 0 2rem; }
.document h2 { font-size: 1.38rem; font-weight: 400; margin: 2.1rem 0 .7rem; }
.document p, .document li { font-size: .91rem; line-height: 1.8; }
.document blockquote { margin: 2rem 0; padding: .25rem 0 .25rem 1.5rem; border-left: 2px solid #a46653; font-size: 1.16rem; line-height: 1.55; font-style: italic; color: #6e4b40; }
.document ul { padding-left: 1.2rem; }`,
  html: `<div class="eyebrow">Attention &nbsp;·&nbsp; Ideas &nbsp;·&nbsp; 6 min read</div>
<h1>The quiet power<br>of deep work</h1>
<p class="dek">In a world engineered for interruption, the ability to focus has become more than a productivity skill. It is a way of doing work that matters.</p>
<p>There is a particular kind of satisfaction that comes from losing yourself in a difficult problem. Time recedes. The noise around you softens. What remains is the work—and the rare feeling that you are equal to it.</p>
<p>Yet for many of us, this experience has become unfamiliar. Our days are divided into ever-smaller increments, punctuated by messages, meetings, and the low hum of things demanding our attention.</p>
<blockquote>Focus is not about shutting out the world. It is about giving something meaningful your whole attention.</blockquote>
<h2>Attention is a creative act</h2>
<p>Deep work is often framed as a discipline: turn off notifications, block the calendar, resist distraction. But at its best, concentration is less like a restriction and more like a form of care. We make space for an idea because we believe it deserves to develop.</p>
<p>This shift matters. When focus becomes a choice rather than a punishment, the environment we build around it can be supportive instead of severe.</p>
<h2>Make room for what matters</h2>
<p>You do not need a perfect routine to begin. Start with a small, protected island of time and one meaningful task.</p>
<ul><li>Choose a clear outcome before you begin.</li><li>Make distraction slightly harder to reach.</li><li>Leave a note for your future self when you stop.</li></ul>
<p>Over time, these modest rituals become something larger: a way of working with greater intention, and a reminder that your attention is worth protecting.</p>`,
};
