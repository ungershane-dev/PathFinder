// Shapes of the data produced by collect_novo.py (data/sections_<term>.json)

export interface Meeting {
  days: string; // e.g. "MW", "TR" (R = Thursday)
  start: string | null; // "0930"
  end: string | null; // "1045"
  building: string | null;
  room: string | null;
  type?: string | null;
  start_date?: string | null;
  end_date?: string | null;
}

export interface Attribute {
  code: string;
  description: string;
}

export interface Section {
  term: string;
  crn: string;
  code: string; // "ECON 10010"
  subject: string;
  number: string;
  section: string | null;
  title: string;
  credits: number | null;
  credits_max: number | null;
  schedule_type: string | null;
  instruction_method: string | null;
  part_of_term: string | null;
  campus?: string; // "Main" or a study-abroad site
  capacity: number | null;
  enrolled: number | null;
  seats_available: number | null;
  waitlist_count: number | null;
  waitlist_capacity: number | null;
  open: boolean | null;
  attributes: Attribute[];
  cross_list: string | null;
  linked: boolean | null;
  link_identifier: string | null;
  meetings: Meeting[];
  instructors: string[];
  restrictions: string;
  /** This section's own description, only present when sections of this course cover different
   * topics (e.g. a University Seminar). Falls back to the shared course-level description otherwise. */
  description?: string;
  /** Same value for every code of a cross-listed class (e.g. ACMS 30540 and MATH 30540). */
  course_group?: string;
  /** Parsed from `restrictions` when the data loads. */
  rules?: import("./restrictions").Restrictions;
  /** Set in responses when a student-specific restriction applies, e.g. "Restricted to Economics". */
  caution?: string;
}

export interface CourseInfo {
  description: string;
  prerequisites: string;
}

export interface Dataset {
  source: string;
  term: string;
  subjects: string[];
  collected_at: string;
  seats_updated_at?: string;
  sections: Section[];
  courses: Record<string, CourseInfo>;
}

export interface SearchFilters {
  q?: string; // free text: title, course code, instructor
  subjects?: string[]; // match ANY of these subjects
  attributes?: string[]; // must have ALL of these attributes
  excludeAttributes?: string[]; // must have NONE of these
  noClassDays?: string[]; // e.g. ["F"] = nothing on Friday
  startAfter?: string; // "1100" = no meeting before 11:00
  endBefore?: string; // "1700" = everything over by 5:00
  levels?: number[]; // 1-4 (first digit of course number)
  openOnly?: boolean;
  inPersonOnly?: boolean;
}

export interface CourseResult {
  code: string;
  title: string;
  subject: string;
  credits: number | null;
  attributes: Attribute[];
  description: string;
  prerequisites: string;
  sections: Section[];
}
