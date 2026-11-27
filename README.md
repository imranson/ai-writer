# AI Writer

A general-purpose writing app (CVs, cover letters, research papers, essays, reports, emails and more) built with TypeScript and **Ollama Cloud** models, ready to deploy on **Railway**.

It is designed around two guarantees:

1. **No invented facts.** Every factual sentence in the final document is traced to a fact from your sources, and an independent model has checked it against a verbatim quote.
2. **No missed instructions.** Every passage of your instructions is mapped to a tracked requirement, and each requirement is verified against the final text.

## How it works

```
Instructions + sources
        │
        ▼
 1. ANALYZE ───────────────────────────────────────────────────────────────
    • Requirements: the analyzer splits instructions (and any guideline docs)
      into atomic requirements. Each must quote your exact words.
      Requirements whose quote can't be found in your text are rejected.
    • Coverage audit: every sentence or clause of your instructions is checked
      for coverage. Uncovered passages are re-analysed. Anything still
      uncovered becomes a verbatim requirement, so nothing is dropped.
    • Facts: each evidence source is broken into atomic facts, each with a
      verbatim quote. A fact is kept only if (a) its quote is found in the
      source, (b) every number in it appears in the source, and (c) a second
      model confirms the statement follows from the quote.
    • Missing info: lists questions about information you haven't given,
      instead of letting the writer guess.
    • Job-ad matching (CVs/letters): keywords are matched to your facts.
      Skills you can't evidence are reported as gaps and never added.
        │
        ▼
 2. WRITE — the writer drafts using only the fact sheet. Each claim carries
    markers like [F12]. Missing info becomes [[MISSING: …]].
        │
        ▼
 3. VERIFY (repeats up to N rounds)
    • Claim check: a separate verifier model judges every sentence against the
      quotes it cites (supported / partial / unsupported / no claim).
    • Number check (code, not AI): every significant number must appear in
      the cited evidence.
    • Requirement check: exact rules for word/character limits, required or
      banned terms and required headings. The rest go to a reviewer model,
      which must quote the passage that satisfies each requirement; a pass
      without a verifiable quote counts as a fail.
    • Repair: fixes are targeted at the flagged blocks, or a full rewrite if
      a requirement failed. The best version so far is kept.
        │
        ▼
 4. FINAL GUARD — anything still not verified is removed (configurable) and
    listed in the report. References are built in code from Crossref/OpenAlex
    metadata, never written by the model.
```

The pipeline follows published methods: decompose → critique → refine for instructions with many constraints ([DeCRIM, EMNLP 2024](https://aclanthology.org/2024.findings-emnlp.458/)), atomic-fact verification ([FActScore](https://arxiv.org/abs/2305.14251)), verification questions per claim ([CoVe-style self-verification](https://arxiv.org/pdf/2609.26229)), a verifier model that differs from the generator ([CaLM](https://arxiv.org/pdf/2406.05365)), and checking references against bibliographic databases ([OpenAlex/Crossref](https://arxiv.org/pdf/2604.18880)).

## Features

- **Document types** with professional conventions: CV/résumé (ATS-friendly), cover letter, research paper, essay, article, report, email, personal statement, general.
- **Sources**: upload PDF/DOCX/TXT/MD/HTML/CSV/TEX files, paste text, fetch a URL, search the web (Ollama web search), search scholarly works (OpenAlex), or add by DOI (Crossref). Each source has a role:
  - *Evidence*: facts can come from it.
  - *Context*: used for tailoring only, e.g. a job ad or a style sample.
  - *Guidelines*: rules to follow, e.g. journal author guidelines. These are turned into requirements.
- **Strict / Assisted grounding**: strict allows only your sources. Assisted also allows tagged general knowledge, highlighted for your review.
- **Citations**: APA, IEEE, MLA, Harvard and Chicago. In-text citations and the reference list are generated from fact markers. Only sources actually cited are listed.
- **Reference checker**: paste any reference list to find fabricated or mis-cited works.
- **Review view**: every sentence is colour-coded by verdict. Click a sentence to see the facts and source quotes behind it.
- **Refine with feedback**: feedback is itself turned into tracked requirements. Requirements it contradicts are marked superseded.
- **Edit and re-verify**: change the draft by hand, then re-check every sentence and requirement.
- **Fill missing info** from the report. Answers become evidence.
- **Versions**: each draft or refinement is kept. Projects are stored in your browser (IndexedDB).
- **Export**: copy, Markdown, DOCX, or print to PDF.

## Run locally

```bash
cp .env.example .env        # set OLLAMA_API_KEY (https://ollama.com/settings/keys)
npm install
npm run dev                 # web on http://localhost:5173, API on :8787
npm test                    # unit + pipeline tests (no API key needed)
```

To use a local Ollama instead of the cloud API, set `OLLAMA_BASE_URL=http://localhost:11434`. Then use `:cloud` model names, e.g. `glm-5.3:cloud`, or local models.

## Deploy on Railway

1. Push this repo to GitHub, then in Railway choose **New Project → Deploy from GitHub repo**. `railway.json` tells Railway to build with the `Dockerfile` and to health-check `/api/health`.
2. Under **Variables**, set:
   - `OLLAMA_API_KEY`: required.
   - `APP_PASSWORD`: strongly recommended. Without it, anyone with the URL can spend your Ollama credits.
   - `SESSION_SECRET`: a random string, e.g. from `openssl rand -hex 32`.
   - Optional: `MODEL_WRITER`, `MODEL_VERIFIER`, `MODEL_ANALYZER`, `CONTACT_EMAIL` (for the Crossref/OpenAlex polite pool), `RATE_LIMIT_PER_MIN`.
3. Under **Settings → Networking**, click **Generate Domain**.

Railway sets `PORT` itself. No database is needed, because projects live in each user's browser.

### Choosing models

Model names must match `GET https://ollama.com/api/tags`. The server warns at startup if a default isn't available, and users can change models in **Settings**. Defaults: writer `glm-5.3`, verifier and analyzer `kimi-k3`. Keep the verifier in a different model family from the writer, so the two models don't share the same blind spots.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `OLLAMA_API_KEY` | — | Ollama Cloud API key |
| `APP_PASSWORD` | — | Password gate for the app |
| `SESSION_SECRET` | derived | HMAC key for session cookies |
| `MODEL_WRITER` / `MODEL_VERIFIER` / `MODEL_ANALYZER` | `glm-5.3` / `kimi-k3` / `kimi-k3` | Default models |
| `OLLAMA_BASE_URL` | `https://ollama.com` | Chat API host |
| `OLLAMA_WEB_URL` | `https://ollama.com` | Web search/fetch host |
| `OLLAMA_THINK` | model default | `true`/`false`/`low`/`medium`/`high` |
| `LLM_CONCURRENCY` | `4` | Parallel model calls per request |
| `RATE_LIMIT_PER_MIN` | `30` | Per-IP limit on AI endpoints |
| `CONTACT_EMAIL`, `OPENALEX_API_KEY` | — | Crossref/OpenAlex etiquette and limits |

## Project layout

```
server/
  index.ts              Hono server: routes, SSE streaming, static files
  llm/                  Ollama client (chat, stream, web search) + JSON/Zod self-correction
  pipeline/
    analyze.ts          requirements + coverage audit, fact extraction + audit, questions, keywords
    verify.ts           sentence-level claim checks, number checks, requirement checks
    orchestrate.ts      draft → verify → repair loop, final guard
    prompts.ts, presets.ts, checks.ts, render.ts
  text/                 deterministic grounding: quote matching, segmentation, markers, numbers
  citations/            Crossref/OpenAlex lookup, reference checking, citation formatting
  sources/, export/     file parsing, DOCX export
shared/types.ts         Zod schemas and types shared by server and client
web/src/                React UI
tests/                  Vitest: text utilities and scripted end-to-end pipeline tests
```

## Limits

No language model system can be literally 100% hallucination-proof. What this app guarantees is narrower and checkable:

- Every sentence it keeps was judged *supported* by a second model, against quotes confirmed to exist in your sources.
- Every number of consequence was matched in code.
- Every requirement was checked by a rule, or by a reviewer that had to quote its evidence.

What remains is the chance that the verifier itself misjudges a sentence. To reduce it, use the strict settings, use a strong verifier from a different model family, and use the click-through evidence view to spot-check.
