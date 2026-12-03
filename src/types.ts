export interface Assignment {
  id: string;
  title: string;
  course: string; // course code/number from Moodle, or free text for custom tasks
  courseName?: string;
  due: string;
  url: string;
  description: string;
  custom?: boolean;
}
export interface Email {
  id: string;
  subject: string;
  from: string;
  received: string;
  preview: string;
  unread: boolean;
  url: string;
}
export interface WindHour {
  time: string;
  speed: number;
  gust: number;
  dir: number;
}
export interface CalEvent {
  id: string;
  title: string;
  start: string; // ISO instant, or YYYY-MM-DD when allDay
  end: string;
  allDay: boolean;
  location?: string;
}
export interface SourceStatus {
  configured: boolean;
  ok?: boolean;
  at?: string;
  error?: string;
}
export interface Data {
  updatedAt: string;
  assignments: Assignment[];
  events?: CalEvent[];
  emails: Email[];
  wind: WindHour[];
  feed?: { path: string };
  status: Partial<Record<'moodle' | 'outlook' | 'gmail' | 'wind' | 'apple', SourceStatus>>;
}
