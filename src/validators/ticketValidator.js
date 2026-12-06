import { z } from "zod";
import {
  ticketCategoryEnum,
  ticketStatusEnum,
  ticketPriorityEnum,
} from "./enums.js";
import { objectId, searchTerm, intParam, escapeRegex } from "./common.js";

const ticketFields = {
  subject: z.string().trim().min(5).max(200),
  description: z.string().trim().min(10).max(5000),
  category: ticketCategoryEnum,
  priority: ticketPriorityEnum,
};

export const createTicketSchema = z.object({
  ...ticketFields,
  priority: ticketFields.priority.optional().default("medium"),
});

/**
 * Owner may edit their own ticket's content — not status/assignment.
 * Built field-by-field WITHOUT defaults: `.partial()` of the create schema
 * would still apply the priority default, so `{}` would parse as
 * `{ priority: "medium" }` and slip past the "at least one field" check.
 */
export const updateTicketSchema = z
  .object({
    subject: ticketFields.subject.optional(),
    description: ticketFields.description.optional(),
    category: ticketFields.category.optional(),
    priority: ticketFields.priority.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const statusUpdateSchema = z.object({
  status: ticketStatusEnum,
});

export const assignSchema = z.object({
  /** staff/admin userId to assign to, or null to unassign. */
  assignedTo: objectId.nullable(),
});

const baseListQuery = {
  status: ticketStatusEnum.optional(),
  category: ticketCategoryEnum.optional(),
  priority: ticketPriorityEnum.optional(),
  search: searchTerm.optional(),
  page: intParam(1, 10000).optional().default(1),
  limit: intParam(1, 100).optional().default(20),
};

/** GET /api/tickets/my — students see only their own (filter by userId server-side). */
export const listMyTicketsQuerySchema = z.object(baseListQuery);

/** GET /api/tickets — staff/admin listing with optional assignee filter. */
export const listAllTicketsQuerySchema = z.object({
  ...baseListQuery,
  assignedTo: objectId.optional(),
  unassigned: z.enum(["true", "false"]).optional(),
});

export const idParamSchema = z.object({ id: objectId });

export { escapeRegex };
