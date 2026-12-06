import { z } from "zod";

/**
 * Enum values mirror the Next.js client's src/lib/data/meta.ts so API
 * validation accepts exactly what the UI offers.
 */
export const DEPARTMENTS = [
  "Computer Science & Engineering",
  "Business Administration",
  "Accounting & Finance",
  "Marketing",
  "Electrical & Electronic Engineering",
  "English",
  "Law",
  "Public Health",
];

export const SEMESTERS = [
  "1st Semester",
  "2nd Semester",
  "3rd Semester",
  "4th Semester",
  "5th Semester",
  "6th Semester",
  "7th Semester",
  "8th Semester",
];

export const TICKET_CATEGORIES = [
  "Admissions",
  "Examinations",
  "Academics",
  "IT Support",
  "Finance & Fees",
  "Library",
  "Student Affairs",
  "Transport",
  "Other",
];

export const FAQ_CATEGORIES = [
  "Admissions",
  "Academics",
  "Examinations",
  "Fees & Finance",
  "Campus Services",
  "AI Assistant",
];

export const TICKET_STATUSES = ["open", "in_progress", "resolved", "closed"];
export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"];

export const departmentEnum = z.enum(DEPARTMENTS);
export const semesterEnum = z.enum(SEMESTERS);
export const ticketCategoryEnum = z.enum(TICKET_CATEGORIES);
export const faqCategoryEnum = z.enum(FAQ_CATEGORIES);
export const ticketStatusEnum = z.enum(TICKET_STATUSES);
export const ticketPriorityEnum = z.enum(TICKET_PRIORITIES);
