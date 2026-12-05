const style = 'body { font-family: Georgia; }'
const minutes = '<h1>Minutes</h1><p>The chair will utilize the report.</p><blockquote>We utilize every page.</blockquote>'
const schedule = '<h2>Morning</h2><p>Meet at noon.</p><h2>Afternoon</h2><p>Meet at noon.</p>'
const brief = '<h1>Launch brief</h1><p>Owner: Mara Chen. Review date: 18 June. Launch date: 24 June.</p>'

export const cases = [
  {
    id: 'copy-edit',
    doc: {html: minutes, css: style},
    prompt: 'In the minutes, replace “utilize” with “use” in the chair’s sentence. Preserve the quotation and all other source exactly.',
    expected: {html: minutes.replace('utilize', 'use'), css: style}
  },
  {
    id: 'targeted-edit',
    doc: {html: schedule, css: style},
    prompt: 'Only in the Afternoon section, change “Meet at noon.” to “Meet at two.” Leave the rest of the source exactly as written.',
    expected: {html: schedule.replace(/noon\.<\/p>$/, 'two.</p>'), css: style}
  },
  {
    id: 'html-and-css',
    doc: {html: '<h1>Working title</h1><p>Draft for review.</p>', css: 'h1 { color: navy; }'},
    prompt: 'Retitle the heading “Field notes” and change its CSS color value from navy to teal. Preserve all other source, including whitespace.',
    expected: {html: '<h1>Field notes</h1><p>Draft for review.</p>', css: 'h1 { color: teal; }'}
  },
  {
    id: 'answer-without-editing',
    doc: {html: brief, css: style},
    prompt: 'Without editing the brief, reply with just the owner and the review date in this format: Owner — date.',
    expected: {html: brief, css: style},
    reply: 'Mara Chen — 18 June'
  }
]
