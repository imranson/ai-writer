export interface WritingFormat {
  id: string;
  label: string;
  description: string;
  guidance: string;
}

export const formats: WritingFormat[] = [
  { id: 'general', label: 'General writing', description: 'A flexible starting point for any document.', guidance: 'Infer the genre and structure from the brief. Follow any custom format the writer specifies.' },
  { id: 'cv', label: 'CV / Résumé', description: 'Present experience, skills, and achievements.', guidance: 'Use scannable headings and concise accomplishment bullets. Use only supplied experience, dates, qualifications and metrics.' },
  { id: 'research', label: 'Research paper', description: 'Develop an argument grounded in sources.', guidance: 'Follow the requested discipline and citation style. Separate supplied evidence from interpretation. Never invent references, methods or results. Mark unsupported claims [source needed].' },
  { id: 'article', label: 'Article', description: 'Explore a subject for a specific audience.', guidance: 'Use an engaging opening, a clear through-line, and informative sections.' },
  { id: 'letter', label: 'Letter', description: 'Address a reader with a clear purpose.', guidance: 'Write a natural salutation, focused body, and suitable closing.' },
  { id: 'proposal', label: 'Proposal', description: 'Outline an idea, its scope, and next steps.', guidance: 'Explain the need, approach, deliverables, and next steps. Identify assumptions.' },
  { id: 'fiction', label: 'Creative writing', description: 'Develop a story, scene, or poem.', guidance: 'Follow the genre and perspective in the brief. Invent fictional details where appropriate.' },
  { id: 'report', label: 'Report', description: 'Organise findings and recommendations.', guidance: 'State the purpose, summarise evidence, and distinguish findings from recommendations.' }
];
export const tones = ['Professional', 'Conversational', 'Academic', 'Warm', 'Persuasive', 'Neutral'] as const;
export const lengths = ['Short', 'Medium', 'Long'] as const;
export type Tone = typeof tones[number];
export type Length = typeof lengths[number];
export interface WritingBrief {
  brief: string;
  format: string;
  tone: Tone;
  length: Length;
  notes: string;
}
export interface ModelSettings { models: string[]; defaultModel: string; requiresPassword: boolean; configured: boolean }
