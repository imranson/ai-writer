/**
 * Document formats. Shared by the server (to build prompts) and the web app
 * (to render each format's form). Adding a format = adding an entry here.
 */

export type FieldKind = 'text' | 'textarea' | 'select';

export interface FieldDef {
  id: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  help?: string;
  options?: string[];
  rows?: number;
  /** Shown first and highlighted; the brief is still sent if it is empty. */
  primary?: boolean;
}

export type Category = 'Career' | 'Academic' | 'Business' | 'Marketing' | 'Creative' | 'General';

export interface FormatDef {
  id: string;
  name: string;
  category: Category;
  description: string;
  /** Single glyph shown on the format card. */
  glyph: string;
  fields: FieldDef[];
  /** Expert conventions for this kind of document, injected into the system prompt. */
  guidance: string;
  /** Target words for the short / medium / long presets. */
  lengths: [number, number, number];
  defaultTone: string;
  /** false = fiction etc., where the model may invent details. */
  factual: boolean;
  /** Long, sectioned documents: suggest the outline-first workflow. */
  outlineFirst?: boolean;
}

export const TONES = [
  'Professional',
  'Formal',
  'Academic',
  'Confident',
  'Friendly',
  'Conversational',
  'Persuasive',
  'Enthusiastic',
  'Empathetic',
  'Neutral',
  'Witty',
  'Inspirational',
] as const;

export const LANGUAGES = [
  'English (UK)',
  'English (US)',
  'English (Australia)',
  'English (Canada)',
  'Spanish',
  'French',
  'German',
  'Italian',
  'Portuguese',
  'Dutch',
  'Polish',
  'Arabic',
  'Hindi',
  'Chinese (Simplified)',
  'Japanese',
  'Korean',
] as const;

export const CITATION_STYLES = ['APA 7', 'MLA 9', 'Harvard', 'Chicago (author-date)', 'IEEE', 'Vancouver', 'None'];

const citationField: FieldDef = {
  id: 'citationStyle',
  label: 'Citation style',
  kind: 'select',
  options: CITATION_STYLES,
  help: 'Only sources you add under Reference material are cited.',
};

const jobAdField: FieldDef = {
  id: 'jobAd',
  label: 'Job advert (optional)',
  kind: 'textarea',
  rows: 5,
  placeholder: 'Paste the job description to tailor to.',
};

export const FORMATS: FormatDef[] = [
  /* ------------------------------------------------------------- Career */
  {
    id: 'cv',
    name: 'CV / Résumé',
    category: 'Career',
    description: 'ATS-friendly CV tailored to a role.',
    glyph: '◧',
    lengths: [350, 600, 900],
    defaultTone: 'Professional',
    factual: true,
    fields: [
      { id: 'contact', label: 'Name & contact details', kind: 'text', placeholder: 'Jane Doe · London · jane@example.com · linkedin.com/in/jane', primary: true },
      { id: 'targetRole', label: 'Target role', kind: 'text', placeholder: 'e.g. Senior Product Designer', primary: true },
      { id: 'experience', label: 'Work experience', kind: 'textarea', rows: 7, placeholder: 'Roles, employers, dates and what you achieved. Rough notes are fine.', primary: true },
      { id: 'education', label: 'Education', kind: 'textarea', rows: 3 },
      { id: 'skills', label: 'Skills', kind: 'textarea', rows: 3, placeholder: 'Tools, technical skills, languages…' },
      { id: 'extras', label: 'Other', kind: 'textarea', rows: 3, placeholder: 'Certifications, projects, awards, volunteering, publications…' },
      { id: 'cvStyle', label: 'CV style', kind: 'select', options: ['Reverse-chronological', 'Skills-based', 'Academic CV', 'Graduate / entry-level'] },
      jobAdField,
    ],
    guidance: `- Structure: "# Full Name", a single contact line, then "## Profile" (3–4 lines), "## Experience", "## Education", "## Skills", plus optional sections (Certifications, Projects, Publications, Languages) only when information exists.
- Experience: reverse-chronological. Each role is a "### Job Title — Employer" heading followed by an italic line with location and dates (e.g. *London · Mar 2022 – Present*), then 3–6 bullets.
- Bullets start with a strong action verb, describe impact rather than duties, and quantify results only with figures the user gave. No personal pronouns ("I", "my").
- Be ATS-friendly: plain headings, no tables, columns, icons or images; consistent date format; mirror relevant keywords from the job advert truthfully.
- Never claim a skill, qualification or achievement the user did not state. Missing dates or metrics become placeholders like [Month Year] or [add metric].
- Do not include photo, age, date of birth, marital status or "References available on request".
- Skills-based style: lead with grouped "## Key Skills" sections evidenced by examples, then a brief employment history. Academic CV: add Publications, Grants, Teaching and Conferences, and length may exceed two pages.`,
  },
  {
    id: 'cover-letter',
    name: 'Cover letter',
    category: 'Career',
    description: 'Persuasive letter that maps your experience to the role.',
    glyph: '✉',
    lengths: [220, 330, 450],
    defaultTone: 'Confident',
    factual: true,
    fields: [
      { id: 'role', label: 'Role', kind: 'text', placeholder: 'e.g. Marketing Manager', primary: true },
      { id: 'company', label: 'Company', kind: 'text', primary: true },
      { id: 'recipient', label: 'Hiring manager (optional)', kind: 'text', placeholder: 'e.g. Ms Patel' },
      { id: 'background', label: 'Your relevant experience & achievements', kind: 'textarea', rows: 6, primary: true },
      { id: 'motivation', label: 'Why this role / company', kind: 'textarea', rows: 3 },
      { id: 'yourName', label: 'Your name', kind: 'text' },
      jobAdField,
    ],
    guidance: `- 3–4 short paragraphs plus salutation and sign-off. Address the named person if given, otherwise "Dear Hiring Manager,".
- Opening: name the role and lead with your strongest, most relevant selling point. Avoid clichés such as "I am writing to apply for…" or "I believe I am the perfect candidate".
- Middle: 1–2 paragraphs mapping 2–3 of the employer's key requirements to specific evidence from the user's experience. Show, do not list; do not repeat the CV wholesale.
- Show genuine, specific interest in the company using only details provided in the brief or job advert.
- Close confidently with a call to action, then "Yours sincerely," (named recipient) or "Yours faithfully," (unnamed, UK) / "Sincerely," (US), and the user's name.
- Fit on one page.`,
  },
  {
    id: 'personal-statement',
    name: 'Personal statement',
    category: 'Career',
    description: 'University, graduate school or scholarship applications.',
    glyph: '✎',
    lengths: [500, 650, 1000],
    defaultTone: 'Confident',
    factual: true,
    fields: [
      { id: 'purpose', label: 'Purpose', kind: 'select', options: ['University admission (UCAS)', 'Graduate school (SOP)', 'Scholarship', 'Fellowship', 'Job application'], primary: true },
      { id: 'program', label: 'Course / programme', kind: 'text', placeholder: 'e.g. MSc Computer Science, University of Edinburgh', primary: true },
      { id: 'story', label: 'Experiences & achievements', kind: 'textarea', rows: 6, placeholder: 'Studies, projects, work, reading, activities, turning points…', primary: true },
      { id: 'goals', label: 'Goals & motivation', kind: 'textarea', rows: 3 },
      { id: 'limit', label: 'Word / character limit', kind: 'text', placeholder: 'e.g. 4,000 characters' },
    ],
    guidance: `- Open with a specific, genuine moment or idea that shows motivation. Avoid clichés ("Ever since I was young…", "I have always been passionate about…") and dictionary definitions.
- Reflect, do not list: for every experience, explain what was learned and how it prepares the applicant for this programme.
- Spend most of the text on academic or professional substance; extracurriculars briefly and only where relevant.
- End by connecting the programme to future goals.
- UCAS (2026 entry onwards): answer three questions under these headings: "Why do you want to study this course or subject?", "How have your qualifications and studies helped you to prepare for this course or subject?", "What else have you done to prepare outside of education, and why are these experiences useful?". The total is at most 4,000 characters including spaces, with at least 350 characters per answer.
- Respect any stated word or character limit strictly.`,
  },
  {
    id: 'linkedin',
    name: 'LinkedIn profile',
    category: 'Career',
    description: 'Headline and About section that get found.',
    glyph: 'in',
    lengths: [150, 280, 400],
    defaultTone: 'Conversational',
    factual: true,
    fields: [
      { id: 'role', label: 'Current or target role', kind: 'text', primary: true },
      { id: 'experience', label: 'Experience & strengths', kind: 'textarea', rows: 6, primary: true },
      { id: 'goals', label: 'What you want from LinkedIn', kind: 'text', placeholder: 'e.g. attract recruiters, win clients, build a network' },
      { id: 'keywords', label: 'Keywords to rank for', kind: 'text' },
    ],
    guidance: `- Output "## Headline" (at most 220 characters: role, specialism and value, with keywords) and "## About" (at most 2,600 characters, written in the first person).
- The first two lines of About must hook the reader, because only they show before "see more".
- Short paragraphs, concrete achievements, natural keyword use, and a call to action at the end.
- Optionally add "## Top skills" with 5 skills drawn only from the brief.`,
  },

  /* ----------------------------------------------------------- Academic */
  {
    id: 'research-paper',
    name: 'Research paper',
    category: 'Academic',
    description: 'Structured paper (IMRaD, review, theoretical…).',
    glyph: '∑',
    lengths: [2000, 4000, 7000],
    defaultTone: 'Academic',
    factual: true,
    outlineFirst: true,
    fields: [
      { id: 'title', label: 'Title or topic', kind: 'text', primary: true },
      { id: 'discipline', label: 'Discipline', kind: 'text', placeholder: 'e.g. Public health, Machine learning' },
      { id: 'question', label: 'Research question / aim', kind: 'textarea', rows: 3, primary: true },
      { id: 'methods', label: 'Methods & data', kind: 'textarea', rows: 4 },
      { id: 'findings', label: 'Results / findings', kind: 'textarea', rows: 4, help: 'Results are never invented. Missing data becomes a placeholder.' },
      { id: 'paperType', label: 'Paper type', kind: 'select', options: ['Empirical (IMRaD)', 'Review article', 'Theoretical / argumentative', 'Case study', 'Conference paper'] },
      citationField,
    ],
    guidance: `- Empirical papers use IMRaD: "# Title", "## Abstract" (150–250 words), a "**Keywords:**" line, "## Introduction" (context, gap, aim or research question), "## Literature Review" or "## Related Work", "## Methods", "## Results", "## Discussion" (interpretation, comparison with prior work, limitations, implications), "## Conclusion", "## References".
- Review articles organise the body thematically. Theoretical papers develop an argument section by section. Case studies cover background, case description, analysis and lessons.
- Formal academic register: precise, hedged claims ("suggests", "is associated with"); past tense for methods and results, present tense for established knowledge.
- Never fabricate data, statistics, results, participants or quotations. Where results are needed but not provided, write a clearly marked placeholder such as [Insert result: …].
- Use subheadings (###) inside long sections. Use Markdown tables only for data the user supplied.`,
  },
  {
    id: 'essay',
    name: 'Essay',
    category: 'Academic',
    description: 'Argumentative, analytical, reflective and more.',
    glyph: '¶',
    lengths: [600, 1200, 2500],
    defaultTone: 'Academic',
    factual: true,
    fields: [
      { id: 'question', label: 'Essay question or prompt', kind: 'textarea', rows: 3, primary: true },
      { id: 'essayType', label: 'Essay type', kind: 'select', options: ['Argumentative', 'Analytical', 'Expository', 'Compare & contrast', 'Reflective', 'Narrative'] },
      { id: 'thesis', label: 'Your position / thesis (optional)', kind: 'textarea', rows: 2 },
      { id: 'points', label: 'Key points or evidence', kind: 'textarea', rows: 5 },
      { id: 'level', label: 'Level', kind: 'select', options: ['Undergraduate', 'Postgraduate', 'High school / A-level', 'General audience'] },
      citationField,
    ],
    guidance: `- "# Title", then continuous prose. Use no section headings unless the user asks for them.
- Introduction: hook, context, and a clear, arguable thesis that previews the structure.
- Body: one idea per paragraph, each with topic sentence → evidence → analysis → link back to the thesis.
- Argumentative essays address and rebut the strongest counter-argument. Compare & contrast essays use a consistent point-by-point structure. Reflective essays can follow a model such as Gibbs (description, feelings, evaluation, analysis, conclusion, action plan) in the first person.
- Conclusion: synthesise, show significance, and introduce no new evidence.
- Match the sophistication to the stated level.`,
  },
  {
    id: 'literature-review',
    name: 'Literature review',
    category: 'Academic',
    description: 'Thematic synthesis of the sources you provide.',
    glyph: '❡',
    lengths: [1200, 2500, 5000],
    defaultTone: 'Academic',
    factual: true,
    outlineFirst: true,
    fields: [
      { id: 'topic', label: 'Topic / review question', kind: 'textarea', rows: 2, primary: true },
      { id: 'scope', label: 'Scope', kind: 'textarea', rows: 2, placeholder: 'Time range, inclusion criteria, disciplines…' },
      { id: 'themes', label: 'Themes to cover (optional)', kind: 'textarea', rows: 3 },
      citationField,
    ],
    guidance: `- "# Title", "## Introduction" (scope, importance, organisation), thematic body sections (## per theme), "## Gaps and Future Directions", "## Conclusion", "## References".
- Synthesise, do not summarise source by source: compare, contrast and connect findings across sources, note agreements, contradictions and methodological strengths and weaknesses.
- Discuss only works present in the reference material. If none are provided, write the structure with [citation needed] markers and say in a note at the top that sources must be added.`,
  },
  {
    id: 'abstract',
    name: 'Abstract',
    category: 'Academic',
    description: 'Concise abstract of a paper or project.',
    glyph: '≡',
    lengths: [150, 250, 350],
    defaultTone: 'Academic',
    factual: true,
    fields: [
      { id: 'work', label: 'Paper or research summary', kind: 'textarea', rows: 8, placeholder: 'Paste the paper, or describe aims, methods, results and conclusions.', primary: true },
      { id: 'abstractType', label: 'Structure', kind: 'select', options: ['Unstructured (single paragraph)', 'Structured (Background / Methods / Results / Conclusions)'] },
      { id: 'limit', label: 'Word limit', kind: 'text', placeholder: 'e.g. 250 words' },
    ],
    guidance: `- Cover purpose, methods, key results (with the user's figures) and conclusions or implications, in that order.
- Unstructured: one paragraph, no headings. Structured: bold run-in labels (**Background:**, **Methods:**, **Results:**, **Conclusions:**).
- No citations, abbreviations without definition, or claims absent from the source material. Respect the word limit strictly.
- Output only the abstract, optionally followed by a "**Keywords:**" line.`,
  },

  /* ----------------------------------------------------------- Business */
  {
    id: 'report',
    name: 'Report',
    category: 'Business',
    description: 'Business, technical, status or incident reports.',
    glyph: '▤',
    lengths: [600, 1500, 3000],
    defaultTone: 'Professional',
    factual: true,
    outlineFirst: true,
    fields: [
      { id: 'subject', label: 'Subject', kind: 'text', primary: true },
      { id: 'reportType', label: 'Report type', kind: 'select', options: ['Business report', 'Technical report', 'Progress / status update', 'Incident report', 'Market analysis', 'Feasibility study'] },
      { id: 'purpose', label: 'Purpose & readers', kind: 'textarea', rows: 2 },
      { id: 'findings', label: 'Data, findings & notes', kind: 'textarea', rows: 7, primary: true },
      { id: 'recommendations', label: 'Recommendations (optional)', kind: 'textarea', rows: 3 },
    ],
    guidance: `- "# Title", "## Executive Summary" (the key findings and recommendations in a few sentences, so a busy reader can stop there), "## Introduction" (purpose, scope, method), "## Findings" (### subsections), "## Analysis", "## Recommendations" (numbered, specific, actionable, with owner or timeframe where known), "## Conclusion", and "## Next Steps" when relevant.
- Incident reports: summary, timeline, impact, root cause, resolution, follow-up actions. Status updates: progress against plan, risks and issues, next period.
- Put comparisons and figures in Markdown tables when the user provided the data. Lead with conclusions, then support them.`,
  },
  {
    id: 'proposal',
    name: 'Business proposal',
    category: 'Business',
    description: 'Win work with a clear, benefit-led proposal.',
    glyph: '◇',
    lengths: [500, 1200, 2500],
    defaultTone: 'Persuasive',
    factual: true,
    fields: [
      { id: 'client', label: 'Client / recipient', kind: 'text', primary: true },
      { id: 'problem', label: 'Their problem or goal', kind: 'textarea', rows: 3, primary: true },
      { id: 'solution', label: 'Your proposed solution', kind: 'textarea', rows: 4, primary: true },
      { id: 'terms', label: 'Deliverables, timeline & budget', kind: 'textarea', rows: 4 },
      { id: 'whyUs', label: 'Why you', kind: 'textarea', rows: 3, placeholder: 'Track record, case studies, team…' },
    ],
    guidance: `- "# Proposal title", "## Executive Summary", "## The Challenge", "## Proposed Solution", "## Scope & Deliverables", "## Timeline", "## Investment", "## Why Us", "## Next Steps".
- Write from the client's perspective: lead with outcomes and benefits, back them with specifics.
- Present timelines and pricing in Markdown tables when details are provided. Never invent prices, dates or credentials; use placeholders like [£ amount].
- End with a clear next step (call, sign-off, start date).`,
  },
  {
    id: 'email',
    name: 'Email',
    category: 'Business',
    description: 'Clear emails that get the reply you need.',
    glyph: '@',
    lengths: [80, 150, 300],
    defaultTone: 'Professional',
    factual: true,
    fields: [
      { id: 'recipient', label: 'To (name / role)', kind: 'text', primary: true },
      { id: 'purpose', label: 'What should this email achieve?', kind: 'textarea', rows: 3, primary: true },
      { id: 'points', label: 'Key points', kind: 'textarea', rows: 4 },
      { id: 'emailType', label: 'Type', kind: 'select', options: ['General', 'Request', 'Follow-up', 'Cold outreach', 'Thank-you', 'Apology', 'Announcement', 'Complaint', 'Resignation', 'Reply'] },
      { id: 'thread', label: 'Email you are replying to (optional)', kind: 'textarea', rows: 4 },
      { id: 'yourName', label: 'Your name', kind: 'text' },
    ],
    guidance: `- First line: "**Subject:** …" (specific, under about 8 words). Then greeting, body and sign-off.
- State the purpose in the first one or two sentences. Keep paragraphs to 1–3 sentences.
- Make any request explicit, with a deadline if one was given. Cold outreach: personalised opener, value for the recipient, one low-friction ask.
- Close politely and sign with the user's name, or [Your name].`,
  },

  /* ---------------------------------------------------------- Marketing */
  {
    id: 'blog-post',
    name: 'Blog post / article',
    category: 'Marketing',
    description: 'SEO-aware articles, guides and listicles.',
    glyph: '❝',
    lengths: [700, 1200, 2200],
    defaultTone: 'Conversational',
    factual: true,
    fields: [
      { id: 'topic', label: 'Topic / working title', kind: 'text', primary: true },
      { id: 'articleType', label: 'Article type', kind: 'select', options: ['How-to guide', 'Listicle', 'Explainer', 'Opinion', 'Case study', 'News'] },
      { id: 'points', label: 'Key points to cover', kind: 'textarea', rows: 5, primary: true },
      { id: 'keywords', label: 'SEO keywords (optional)', kind: 'text' },
      { id: 'cta', label: 'Call to action (optional)', kind: 'text' },
    ],
    guidance: `- "# Headline" that is specific and compelling, a 2–3 sentence hook introduction, scannable "##" subheadings, short paragraphs, bullet lists where useful, concrete examples, and a conclusion with the call to action.
- Use the primary keyword naturally in the headline, the first paragraph and at least one subheading. Never keyword-stuff.
- If keywords were given, end with a horizontal rule and "**Meta description:** …" (at most 155 characters).
- Statistics or studies appear only if they are in the brief or reference material.`,
  },
  {
    id: 'social-post',
    name: 'Social media post',
    category: 'Marketing',
    description: 'Platform-native posts with hooks and hashtags.',
    glyph: '#',
    lengths: [40, 120, 250],
    defaultTone: 'Conversational',
    factual: true,
    fields: [
      { id: 'platform', label: 'Platform', kind: 'select', options: ['LinkedIn', 'X (Twitter)', 'Instagram', 'Facebook', 'Threads', 'Bluesky', 'TikTok caption'], primary: true },
      { id: 'topic', label: 'What is the post about?', kind: 'textarea', rows: 4, primary: true },
      { id: 'cta', label: 'Call to action (optional)', kind: 'text' },
      { id: 'variations', label: 'Variations', kind: 'select', options: ['1', '3', '5'] },
      { id: 'hashtags', label: 'Hashtags', kind: 'select', options: ['A few', 'None', 'Many'] },
    ],
    guidance: `- Respect platform limits: X 280 characters, Bluesky 300, Threads 500, Instagram captions 2,200 (about 125 visible), LinkedIn 3,000 (about 210 visible before "see more"), TikTok captions short.
- First line is a scroll-stopping hook. Use line breaks for readability. Use emojis sparingly and only if they suit the tone.
- Hashtags at the end: "A few" means 2–4 relevant tags, "Many" means up to 10 (Instagram), "None" means none.
- When asked for several variations, output each under "## Option N", with different angles or hooks.`,
  },
  {
    id: 'product-description',
    name: 'Product description',
    category: 'Marketing',
    description: 'Benefit-led copy for stores and landing pages.',
    glyph: '◈',
    lengths: [90, 180, 350],
    defaultTone: 'Persuasive',
    factual: true,
    fields: [
      { id: 'product', label: 'Product name', kind: 'text', primary: true },
      { id: 'features', label: 'Features & specs', kind: 'textarea', rows: 5, primary: true },
      { id: 'channel', label: 'Where it will appear', kind: 'select', options: ['Online store', 'Amazon listing', 'Landing page', 'Catalogue', 'App store'] },
      { id: 'usp', label: 'What makes it different', kind: 'textarea', rows: 2 },
    ],
    guidance: `- Short benefit-led headline, an opening paragraph about the customer's problem or desire, then scannable bullets turning features into benefits, then specifications.
- Amazon listings: a title of at most 200 characters, 5 bullet points starting with a capitalised benefit phrase, then a description.
- Only state specs, materials, certifications or claims the user provided. No superlatives that cannot be backed ("best in the world").`,
  },
  {
    id: 'press-release',
    name: 'Press release',
    category: 'Marketing',
    description: 'Newsworthy announcements in AP style.',
    glyph: '⌘',
    lengths: [300, 500, 800],
    defaultTone: 'Professional',
    factual: true,
    fields: [
      { id: 'announcement', label: 'What is being announced?', kind: 'textarea', rows: 3, primary: true },
      { id: 'company', label: 'Organisation', kind: 'text', primary: true },
      { id: 'details', label: 'Details (who, what, when, where, why)', kind: 'textarea', rows: 4 },
      { id: 'quotes', label: 'Quotes (with speaker name & title)', kind: 'textarea', rows: 3 },
      { id: 'boilerplate', label: 'About the organisation', kind: 'textarea', rows: 2 },
      { id: 'contact', label: 'Media contact', kind: 'text' },
    ],
    guidance: `- "**FOR IMMEDIATE RELEASE**", "# Headline" (present tense, active), an italic subheadline, then a dateline "CITY, Month Day, Year —" leading into an inverted-pyramid first paragraph covering who, what, when, where and why.
- Body: supporting details, then quotes. Use only quotes the user supplied, verbatim. If none were supplied, insert [Quote from spokesperson, title].
- End with "## About [Organisation]" (the boilerplate), "**Media contact:** …", and a centred "###" end mark.
- Third person, factual, no hype words.`,
  },

  /* ----------------------------------------------------------- Creative */
  {
    id: 'speech',
    name: 'Speech',
    category: 'Creative',
    description: 'Toasts, keynotes, eulogies and presentations.',
    glyph: '♪',
    lengths: [260, 650, 1300],
    defaultTone: 'Inspirational',
    factual: true,
    fields: [
      { id: 'occasion', label: 'Occasion', kind: 'select', options: ['Wedding toast', 'Keynote', 'Graduation', 'Team / all-hands', 'Award acceptance', 'Eulogy', 'Presentation', 'Birthday'], primary: true },
      { id: 'speaker', label: 'Speaker & relationship to audience', kind: 'text', placeholder: 'e.g. Best man, groom’s brother' },
      { id: 'messages', label: 'Key messages', kind: 'textarea', rows: 4, primary: true },
      { id: 'stories', label: 'Stories, names & anecdotes', kind: 'textarea', rows: 4 },
    ],
    guidance: `- Written for the ear: short sentences, rhythm, signposting ("First…", "Here's the thing…"), repetition and the rule of three, and a callback at the end to the opening.
- Strong opening (story, question or striking line); a clear through-line; a memorable close (toast, call to action or reflection).
- Use only anecdotes and names the user provided. Mark spots for personal stories as [Add story about …]. Include sparing *[pause]* cues.
- Length presets correspond to roughly 2, 5 and 10 minutes at about 130 words per minute.`,
  },
  {
    id: 'story',
    name: 'Short story',
    category: 'Creative',
    description: 'Fiction in any genre.',
    glyph: '❦',
    lengths: [800, 2000, 4000],
    defaultTone: 'Witty',
    factual: false,
    fields: [
      { id: 'premise', label: 'Premise', kind: 'textarea', rows: 4, primary: true },
      { id: 'genre', label: 'Genre', kind: 'select', options: ['Literary', 'Fantasy', 'Science fiction', 'Mystery / thriller', 'Romance', 'Horror', 'Humour', "Children's"] },
      { id: 'characters', label: 'Characters', kind: 'textarea', rows: 3 },
      { id: 'setting', label: 'Setting', kind: 'text' },
      { id: 'pov', label: 'Point of view', kind: 'select', options: ['Third person limited', 'First person', 'Third person omniscient', 'Second person'] },
    ],
    guidance: `- "# Title", then the story. Show rather than tell, with specific sensory detail, subtext and natural dialogue.
- A clear arc: an inciting incident, rising tension, a turning point and a resonant ending. A character should want something and face obstacles.
- Vary sentence rhythm. Avoid clichés, purple prose and tidy morals unless the genre calls for them ("Children's" may have a gentle lesson).
- Invented characters, places and events are expected here.`,
  },

  /* ------------------------------------------------------------ General */
  {
    id: 'general',
    name: 'Anything else',
    category: 'General',
    description: 'Describe what you need in your own words.',
    glyph: '✦',
    lengths: [300, 700, 1500],
    defaultTone: 'Professional',
    factual: true,
    fields: [
      { id: 'task', label: 'What should be written?', kind: 'textarea', rows: 6, placeholder: 'e.g. A policy for remote working at a 20-person design studio…', primary: true },
      { id: 'formatHint', label: 'Format (optional)', kind: 'text', placeholder: 'e.g. memo, FAQ, newsletter, poem, policy, user guide' },
    ],
    guidance: `- Infer the conventions of the requested document type and follow them as an expert in that genre would.
- Use Markdown structure (headings, lists, tables) only where it helps the reader.`,
  },
];

export const CATEGORIES: Category[] = ['Career', 'Academic', 'Business', 'Marketing', 'Creative', 'General'];

export function getFormat(id: string): FormatDef {
  return FORMATS.find((f) => f.id === id) ?? FORMATS[FORMATS.length - 1];
}

export type LengthPreset = 'short' | 'medium' | 'long' | 'custom';

export function targetWords(format: FormatDef, preset: LengthPreset, custom?: number): number {
  if (preset === 'custom' && custom && custom > 0) return custom;
  const [s, m, l] = format.lengths;
  return preset === 'short' ? s : preset === 'long' ? l : m;
}
