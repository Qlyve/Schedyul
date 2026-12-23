/**
 * Generic TypeScript shapes matching paginated LMS class-search JSON responses.
 * Intentionally institution-agnostic so the public repository contains no private URLs or data.
 */

export interface RawRequisite {
  req_id?: number;
  course_id?: number;
  req_courses?: string | null;
  req_type?: string | null;
  description?: string | null;
  count?: number | null;
  is_active?: boolean | null;
  course_id_req?: number | null;
}

export interface RawCourseInfo {
  course_id: number;
  sais_course_id?: number | null;
  title: string;
  type?: string | null;
  description?: string | null;
  course_code: string;
  sem_offered?: string | null;
  career?: string | null;
  units: string | number;
  is_repeatable?: boolean;
  is_active?: boolean;
  campus?: string | null;
  equivalent?: number | null;
  is_multiple_enrollment?: boolean;
  subject?: string | null;
  course_number?: string | null;
  contact_hours?: string | null;
  grading?: string | null;
  acad_org?: string | null;
  acad_group?: string | null;
  is_academic?: boolean;
  course_code_title?: string | null;
  acad_orgs?: string[];
  acad_groups?: string[];
  requisites?: RawRequisite[];
}

export interface RawClassDate {
  id?: number;
  class_id?: number;
  date?: string | null;
  mon?: boolean;
  tue?: boolean;
  wed?: boolean;
  thu?: boolean;
  fri?: boolean;
  sat?: boolean;
  start_time?: string | null;
  end_time?: string | null;
}

export interface RawFaculty {
  id?: number;
  name?: string | null;
  full_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}

export interface RawClassBase {
  id: number;
  course_id: number;
  term_id?: number | null;
  parent_class_id: number | null;
  type: string;
  section: string;
  date?: string | null;
  mon?: boolean;
  tue?: boolean;
  wed?: boolean;
  thu?: boolean;
  fri?: boolean;
  sat?: boolean;
  start_time?: string | null;
  end_time?: string | null;
  credit?: string | number | null;
  hours?: string | number | null;
  facility_id?: string | null;
  max_class_size?: number | null;
  active_class_size?: number | null;
  activity?: string | null;
  acad_org?: string | null;
  acad_group?: string | null;
  reserved_count?: number | null;
  hide_faculty?: boolean | null;
  consent?: string | null;
  is_coi_open?: boolean | null;
  status?: string | null;
  deleted_at?: string | null;
  class_dates?: RawClassDate[];
  faculties?: Array<RawFaculty | string>;
}

export interface RawClassRecord extends RawClassBase {
  course_code: string;
  course: RawCourseInfo;
  parent?: RawClassBase | null;
}

export interface RawPaginatedClassesPayload {
  current_page?: number;
  data: RawClassRecord[];
  from?: number | null;
  last_page?: number;
  per_page?: number;
  to?: number | null;
  total?: number;
}

/**
 * Accepted top-level shapes when importing pasted or uploaded JSON files:
 * - Full envelope: `{ classes: { current_page, data: [...] } }`
 * - Direct page object: `{ data: [...] }`
 * - Flat array of class records: `[...]`
 */
export type RawImportPayload =
  | { classes: RawPaginatedClassesPayload }
  | RawPaginatedClassesPayload
  | RawClassRecord[];
