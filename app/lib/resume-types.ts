// lib/resume-types.ts
// Shared shape for Resume.parsedData (stored as JSON string in the DB) and the
// AI suggestions attached to it. Keep this the single source of truth — both
// /api/resume/* routes and lib/resume-format.ts import from here.

export interface ResumeContact {
  name?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  location?: string;
  website?: string;
}

export interface ResumeExperienceEntry {
  title?: string;
  company?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  current?: boolean;
  bullets?: string[];
}

export interface ResumeEducationEntry {
  degree?: string;
  institution?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  gpa?: string;
}

export interface ResumeProjectEntry {
  name?: string;
  description?: string;
  technologies?: string[];
  url?: string;
  bullets?: string[];
}

export interface ResumeCertificationEntry {
  name?: string;
  issuer?: string;
  date?: string;
}

export interface ResumeLanguageEntry {
  language?: string;
  proficiency?: string;
}

/** The canonical structured resume shape produced by /api/resume/upload parsing. */
export interface ParsedResumeData {
  contact: ResumeContact;
  summary: string;
  skills: string[];
  experience: ResumeExperienceEntry[];
  education: ResumeEducationEntry[];
  certifications: ResumeCertificationEntry[];
  projects: ResumeProjectEntry[];
  languages: ResumeLanguageEntry[];
}

export const EMPTY_PARSED_RESUME: ParsedResumeData = {
  contact: {},
  summary: "",
  skills: [],
  experience: [],
  education: [],
  certifications: [],
  projects: [],
  languages: [],
};

export type ResumeSectionKey = keyof ParsedResumeData;

export type SuggestionTag = "critical" | "recommended" | "optional";

export interface ResumeSuggestion {
  id: string;
  section: ResumeSectionKey;
  tag: SuggestionTag;
  issue: string;
  suggestion: string;
}

export interface AtsAnalysis {
  atsScore: number;
  suggestions: ResumeSuggestion[];
}

/** Defensive merge: fills in any missing keys from a possibly-partial object. */
export function normalizeParsedResume(data: unknown): ParsedResumeData {
  const d = (typeof data === "object" && data !== null ? data : {}) as Partial<ParsedResumeData>;
  return {
    contact: typeof d.contact === "object" && d.contact !== null ? d.contact : {},
    summary: typeof d.summary === "string" ? d.summary : "",
    skills: Array.isArray(d.skills) ? d.skills.filter((s) => typeof s === "string") : [],
    experience: Array.isArray(d.experience) ? d.experience : [],
    education: Array.isArray(d.education) ? d.education : [],
    certifications: Array.isArray(d.certifications) ? d.certifications : [],
    projects: Array.isArray(d.projects) ? d.projects : [],
    languages: Array.isArray(d.languages) ? d.languages : [],
  };
}
