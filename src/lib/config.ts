import type { FormatDefinition, StylePreset } from './types';

export const FORMATS: FormatDefinition[] = [
  { id: 'general', name: 'General document', shortName: 'Document', description: 'A flexible starting point for any idea', guidance: 'Choose the clearest structure for the subject and audience.' },
  { id: 'article', name: 'Article / Blog post', shortName: 'Article', description: 'Engaging, readable and well structured', guidance: 'Use a compelling introduction, descriptive subheadings, and a memorable conclusion.' },
  { id: 'research', name: 'Research paper', shortName: 'Research', description: 'Structured academic writing and analysis', guidance: 'Use an abstract, clear sections, evidence-aware claims, and a references section when sources are supplied. Never invent citations or findings.' },
  { id: 'cv', name: 'CV / Résumé', shortName: 'CV / Résumé', description: 'A focused professional profile', guidance: 'Prioritise relevant achievements, concise bullet points, and measurable outcomes. Never invent qualifications or experience.' },
  { id: 'report', name: 'Business report', shortName: 'Report', description: 'Clear insights for better decisions', guidance: 'Include an executive summary, logical findings, and actionable conclusions where appropriate.' },
  { id: 'proposal', name: 'Proposal', shortName: 'Proposal', description: 'Persuasive plans and recommendations', guidance: 'Clarify the problem, proposed approach, value, timeline, and next steps without inventing commitments.' },
  { id: 'essay', name: 'Essay', shortName: 'Essay', description: 'A coherent argument, thoughtfully developed', guidance: 'Build a clear thesis, connected paragraphs, and a conclusion that follows from the argument.' },
  { id: 'letter', name: 'Cover letter', shortName: 'Letter', description: 'A personal and professional introduction', guidance: 'Keep the letter specific, sincere, concise, and grounded in supplied details.' },
];

export const STYLES: StylePreset[] = [
  { id: 'editorial', name: 'Editorial', description: 'Warm, refined, timeless', prompt: 'Elegant editorial layout with a serif display heading, warm paper background, fine rules, and generous spacing.', swatch: '#8a4d3f' },
  { id: 'minimal', name: 'Minimal', description: 'Simple, calm, spacious', prompt: 'Minimalist layout with clean sans-serif typography, black text, white background, and abundant whitespace.', swatch: '#31332f' },
  { id: 'academic', name: 'Academic', description: 'Formal, clear, traditional', prompt: 'Traditional academic typography, highly readable serif body text, restrained headings, and clear section hierarchy.', swatch: '#3f5265' },
  { id: 'modern', name: 'Modern', description: 'Crisp, bold, contemporary', prompt: 'Contemporary layout with strong sans-serif headings, subtle cool-grey surfaces, and confident visual hierarchy.', swatch: '#405ac4' },
  { id: 'warm', name: 'Warm', description: 'Friendly, soft, approachable', prompt: 'Approachable layout with rounded details, soft neutral colours, friendly typography, and warm accent colours.', swatch: '#b8753b' },
];

export const DEFAULT_MODEL = 'gemma4:31b';
export const DEFAULT_PAGE_LIMIT = 4;
