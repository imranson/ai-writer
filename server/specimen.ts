import { writeFile, mkdir } from "node:fs/promises";
import { render } from "./render.js";
const sample = `<style>
body{font-family:Georgia,serif;color:#233b32}
.mast{font:700 10pt Arial,sans-serif;letter-spacing:2pt;border-bottom:1px solid #456356;padding-bottom:12pt}
.kicker,h2,.folio{font:700 8pt Arial,sans-serif;letter-spacing:1.5pt;color:#42735d}
.kicker{margin-top:36pt}
h1{font:normal 48pt/.99 Georgia,serif;letter-spacing:-2pt;margin:14pt 0 16pt}
.deck{font:italic 16pt/1.45 Georgia,serif;color:#526259;max-width:380pt}
.rule{width:36pt;border-top:3pt solid #bf673a;margin:23pt 0}
p{font-size:12pt;line-height:1.65}
blockquote{border-left:2pt solid #bb7450;margin:25pt 0;padding:4pt 18pt;font:italic 18pt/1.4 Georgia,serif;color:#315542}
.folio{border-top:1px solid #9fafa6;padding-top:10pt;margin-top:35pt}
</style><header class="mast">FOLIO &nbsp; / &nbsp; FIELD NOTES</header><p class="kicker">ESSAY &nbsp; · &nbsp; WRITING &amp; CRAFT</p><h1>The art of<br>paying attention</h1><div class="deck">A field guide to noticing the details that give a piece of writing its life.</div><div class="rule"></div><h2>BEGIN WITH A DETAIL</h2><p>Before the first sentence, there is a moment of looking. A chipped blue cup sits at the edge of a desk. The afternoon light falls across an unopened letter. A whole scene can begin with either one.</p><blockquote>Give the reader something they can see before asking them to follow an idea.</blockquote><h2>RETURN TO THE PAGE</h2><p>Read the paragraph aloud. Where the language feels distant, return to the room. Find the object, the gesture, or the small sound that first drew you in.</p><footer class="folio">FOLIO STUDIO &nbsp; / &nbsp; STYLE SPECIMEN</footer>`;
const artifact = await render(sample, 1);
await mkdir("out/web/sample", { recursive: true });
await Promise.all([
  writeFile(
    "out/web/sample/page.png",
    Buffer.from(artifact.images[0].split(",")[1], "base64"),
  ),
  writeFile("out/web/sample/document.pdf", Buffer.from(artifact.pdf, "base64")),
  writeFile("out/web/sample/source.txt", artifact.source),
]);
