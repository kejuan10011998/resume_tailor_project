// Template schema for resume builder (JSON-driven, FlowCV-style)
export type SectionType =
  | 'header'
  | 'experience'
  | 'education'
  | 'skills'
  | 'projects'
  | 'certifications'
  | 'summary'
  | 'custom';

export interface SectionConfig {
  id: string;
  type: SectionType;
  label: string;
  order: number;
  visible: boolean;
  /** Custom field key for 'custom' type */
  fieldKey?: string;
}

export interface TemplateStyle {
  fontFamily: string;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  spacing: number;
  /** e.g. 'single-column' | 'two-column' */
  layout: string;
}

export interface ResumeTemplate {
  id: string;
  userId: string;
  name: string;
  sections: SectionConfig[];
  style: TemplateStyle;
  createdAt: string;
  updatedAt: string;
}

// Job description (parsed from JD link)
export interface JobDescription {
  url: string;
  title?: string;
  company?: string;
  rawText: string;
  parsedAt: string;
}

// Generation request/response
export interface GenerateResumeRequest {
  templateId: string;
  resumeIds: string[];
  jdLinks: string[];
}

export interface GeneratedResume {
  jdUrl: string;
  resumePdfUrl?: string;
  resumeDocxUrl?: string;
  coverLetterPdfUrl?: string;
  coverLetterDocxUrl?: string;
  atsScore?: number;
}

export interface GenerateResumeResponse {
  jobId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  results?: GeneratedResume[];
  error?: string;
}
