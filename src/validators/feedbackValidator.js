import { z } from "zod";
import { objectId, intParam } from "./common.js";

export const createFeedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional().default(""),
  /** Optional link to the ticket this feedback is about (null/omit = none). */
  ticketId: objectId.nullish(),
});

export const listFeedbackQuerySchema = z.object({
  page: intParam(1, 10000).optional().default(1),
  limit: intParam(1, 100).optional().default(20),
});

export const idParamSchema = z.object({ id: objectId });
