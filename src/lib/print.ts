import type { WriterDocument } from './types';

const printStyles = `
  @page { size: A4; margin: 20mm; }
  * { box-sizing: border-box; }
  body { margin: 0; }
  .document {
    margin: 0 !important;
    padding: 0 !important;
    width: auto !important;
    max-width: none !important;
    min-height: 0 !important;
    overflow-wrap: break-word;
  }
  .document section, .document article { break-inside: auto !important; }
  .document :is(h1, h2, h3, h4),
  .document :is(div, header):has(> :is(h2, h3, h4):first-child),
  .document p:has(+ :is(ul, ol)) { break-after: avoid; }
  .document table { width: 100%; border-collapse: collapse; }
  .document tr { break-inside: avoid; }
  .measuring {
    width: 170mm;
    height: 256mm;
    column-width: 170mm;
    column-gap: 0;
    column-fill: auto;
    overflow: hidden;
  }
`;

export async function preparePrint(document: WriterDocument) {
  const frame = window.document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:170mm;height:257mm;border:0;';
  window.document.body.appendChild(frame);

  try {
    const printDocument = frame.contentDocument;
    if (!printDocument) throw new Error('Could not open the print view.');

    printDocument.open();
    printDocument.write('<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>');
    printDocument.close();
    printDocument.title = document.title;
    const customStyles = printDocument.createElement('style');
    customStyles.textContent = document.css;
    const layout = printDocument.createElement('style');
    layout.textContent = printStyles;
    printDocument.head.append(customStyles, layout);
    for (const rule of customStyles.sheet?.cssRules ?? []) {
      if (rule.type === CSSRule.MEDIA_RULE && (rule as CSSMediaRule).media.mediaText === 'print') {
        (rule as CSSMediaRule).media.mediaText = 'all';
      }
    }
    const content = printDocument.createElement('div');
    content.className = 'document';
    content.innerHTML = document.html;
    printDocument.body.append(content);
    await printDocument.fonts.ready;

    // Columns use the printable A4 area to measure page breaks without sending a print job.
    const body = printDocument.body;
    body.classList.add('measuring');
    for (let percent = 100; percent >= 80; percent -= 2) {
      content.style.setProperty('zoom', `${percent}%`, 'important');
      if (body.scrollHeight <= body.clientHeight + 1 && body.scrollWidth <= body.clientWidth * document.pageLimit + 1) {
        body.classList.remove('measuring');
        return frame;
      }
    }

    throw new Error(`This draft exceeds the ${document.pageLimit}-page limit at a readable size. Shorten it or increase Maximum pages.`);
  } catch (error) {
    frame.remove();
    throw error;
  }
}
