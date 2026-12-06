import { z } from "zod";
import { objectId, intParam } from "./common.js";

const conversationFields = {
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().max(50),
};

export const createConversationSchema = z.object({
  title: conversationFields.title.optional().default("New conversation"),
  category: conversationFields.category.optional().default("General"),
});

/**
 * Partial update, but built WITHOUT defaults — `.partial()` of the create
 * schema would re-apply the title/category defaults and an empty `{}` PUT
 * would silently reset the conversation.
 */
export const updateConversationSchema = z
  .object({
    title: conversationFields.title.optional(),
    category: conversationFields.category.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const createMessageSchema = z.object({
  content: z.string().trim().min(1).max(10000),
  /** Optional AI reply is server-generated; clients only send `content`. */
});

export const listMessagesQuerySchema = z.object({
  page: intParam(1, 10000).optional().default(1),
  limit: intParam(1, 100).optional().default(50),
});

export const listConversationsQuerySchema = z.object({
  page: intParam(1, 10000).optional().default(1),
  limit: intParam(1, 100).optional().default(20),
});

export const idParamSchema = z.object({ id: objectId });
