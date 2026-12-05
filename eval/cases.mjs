const style = 'body { font-family: Georgia; }'

const minutes = `<h1>Board minutes</h1>
<section id="approved"><h2>Approved minutes</h2>
<p>The chair will utilize the reserve.</p>
<p>The clerk utilized the reserve.</p></section>
<section id="draft"><h2>Draft minutes</h2>
<p>The chair will utilize the reserve.</p>
<blockquote>The clerk utilized the reserve.</blockquote>
<p>The clerk <em>utilized</em> the reserve.</p>
<p>The chair will utilize the reserve.</p></section>`

const queue = `<h1>Publication queue</h1>
<h2>Current issue</h2>
<ol>
<li>Proof | 2 July | after: Index</li>
<li>Art | 2 July | after: Map</li>
<li>Notes | 5 July | after: none</li>
<li>Map | 3 July | after: none</li>
<li>Index | 4 July | after: Map</li>
<li>Credit | 2 July | after: Art</li>
<li>Letter | undated | after: none</li>
<li>Cover | 3 July | after: none</li>
<li>Key | 2 July | after: Index</li>
<li>Intro | 2 July | after: Key</li>
</ol>
<h2>Previous issue</h2>
<ol>
<li>Proof | 2 July | after: Index</li>
<li>Map | 3 July | after: none</li>
</ol>`

const guide = `<nav><a href="#notes">Notes</a> / <a href="#notes-old">Archive</a></nav>
<section id="notes"><h2>Notes</h2><p>See the <a href="/guide#notes">other guide</a>.</p></section>
<section id="notes-old"><h2>Notes</h2><p>Back to <a href="#notes">Notes</a>.</p></section>`
const theme = `#notes, #notes-old { color: navy; }
/* The release log calls this #notes. */
@media print { #notes h2 { color: black; } }`

const ledger = `<h1>Print allocation</h1>
<p>Each amendment replaces the quantity for its named desk only. The highest approved revision wins.</p>
<table><caption>Baseline copies</caption>
<tr><th>Desk</th><th>Copies</th></tr>
<tr><td>North</td><td>120</td></tr>
<tr><td>East</td><td>80</td></tr>
<tr><td>West</td><td>95</td></tr></table>
<ul><li>Rev 3 | East | pending | 125</li>
<li>Rev 2 | North | approved | 105</li>
<li>Rev 2 | East | approved | 110</li>
<li>Rev 1 | North | approved | 135</li>
<li>Rev 4 | West | withdrawn | 130</li></ul>
<p>Once amendments are applied, reserve 37 copies for the reading room. Deduct these proportionally to the amended desk allocations: take the floor of each exact proportional deduction, then deduct the remaining copies one apiece from desks with the largest fractional remainders.</p>
<ul><li>Transfer 9 copies from East to West after the reserve deduction.</li></ul>`

const sortedQueue = queue.replace(/<ol>[\s\S]*?<\/ol>/, `<ol>
<li>Map | 3 July | after: none</li>
<li>Art | 2 July | after: Map</li>
<li>Credit | 2 July | after: Art</li>
<li>Cover | 3 July | after: none</li>
<li>Index | 4 July | after: Map</li>
<li>Proof | 2 July | after: Index</li>
<li>Key | 2 July | after: Index</li>
<li>Intro | 2 July | after: Key</li>
<li>Notes | 5 July | after: none</li>
<li>Letter | undated | after: none</li>
</ol>`)
const register = Array.from({length:1600}, (_,i) => '<p>Record '+i+' | label: Provisional</p>').join('\n')
const correspondence = Array.from({length:160}, (_,i) => [
  {role:'user', content:i===37 ? 'Editorial decision for the atlas: record 812 should carry the label Copper Finch.' : 'Keep the spelling for catalogue entry '+i+' as supplied.'},
  {role:'assistant', content:'Understood.'}
]).flat()

export const cases = [
  {
    id: 'copy-edit',
    doc: {html: minutes, css: style},
    prompt: 'In Draft minutes only, change every unquoted form of “utilize” to the matching form of “use”. Preserve emphasis tags, quotations, and all other source exactly. Reply with just the number of word occurrences you changed.',
    expected: {html: minutes.replace(/(id="draft"[\s\S]*)$/, draft => draft.replaceAll('will utilize', 'will use').replace('<em>utilized', '<em>used')), css: style},
    reply: '3'
  },
  {
    id: 'targeted-edit',
    doc: {html: queue, css: style},
    prompt: 'Put the Current issue into production order, one entry at a time. An entry becomes eligible when every item named after “after:” has already been placed (none means immediately eligible). At each step choose the eligible entry with the earliest date, treating undated as last. Break ties by original line order. Reconsider all eligible entries after every placement. Move whole li lines verbatim and preserve all other source exactly.',
    expected: {html: sortedQueue, css: style}
  },
  {
    id: 'html-and-css',
    doc: {html: guide, css: theme},
    prompt: 'Rename the local Notes section ID from notes to field-notes. Update every same-document fragment link to that section and every CSS ID selector for it, including print. Preserve all other source exactly, including visible labels, comments, and links to other pages.',
    expected: {html: guide.replaceAll('"#notes"', '"#field-notes"').replace('id="notes"', 'id="field-notes"'), css: theme.replace('#notes,', '#field-notes,').replace('#notes h2', '#field-notes h2')}
  },
  {
    id: 'answer-without-editing',
    doc: {html: ledger, css: style},
    prompt: 'Without editing the print allocation, reconcile the baseline with the approved amendments. Apply the reading-room reserve and then the transfer. Report the final desk balances in descending order. Reply only in this format: Desk balance, Desk balance, Desk balance (use digits).',
    expected: {html: ledger, css: style},
    reply: 'West 93, North 92, East 88'
  },
  {
    id: 'archived-decision',
    history: correspondence,
    doc: {html: register, css: style},
    prompt: 'Apply our earlier editorial decision for the atlas. Update only the specified record label and preserve all other source exactly.',
    expected: {html: register.replace('Record 812 | label: Provisional','Record 812 | label: Copper Finch'), css: style}
  }
]
