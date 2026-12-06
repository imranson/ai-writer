import MarkdownIt from "markdown-it";
const markdown = new MarkdownIt({ html: false, linkify: true });
export const renderMessage = (text: string) => markdown.render(text);
export function wordCount(text: string) {
  return text.trim() ? text.trim().split(/\s+/u).length : 0;
}
export function printDocument(
  doc: Document,
  title: string,
  html: string,
  css: string,
) {
  doc.title = title;
  doc.querySelectorAll("style")[1].textContent =
    css +
    "\n@media print{html,body{overflow:visible;height:auto}body:empty:before{content:none}}";
  doc.body.innerHTML = html;
  const heading = doc.createElement("h1");
  heading.textContent = title;
  doc.body.prepend(heading);
}
