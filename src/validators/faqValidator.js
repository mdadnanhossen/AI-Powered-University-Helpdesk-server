import { z } from "zod";
import { faqCategoryEnum } from "./enums.js";
import { objectId, searchTerm, intParam, escapeRegex } from "./common.js";

const faqFields = {
  question: z.string().trim().min(5).max(300),
  answer: z.string().trim().min(5).max(5000),
  category: faqCategoryEnum,
  published: z.boolean(),
};

export const createFaqSchema = z.object({
  ...faqFields,
  published: faqFields.published.optional().default(true),
});

/**
 * Partial update, but built WITHOUT defaults — `.partial()` of the create
 * schema would keep the published default and let `{}` pass validation.
 */
export const updateFaqSchema = z
  .object({
    question: faqFields.question.optional(),
    answer: faqFields.answer.optional(),
    category: faqFields.category.optional(),
    published: faqFields.published.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const listFaqsQuerySchema = z.object({
  category: faqCategoryEnum.optional(),
  search: searchTerm.optional(),
  published: z.enum(["true", "false"]).optional(),
  page: intParam(1, 10000).optional().default(1),
  limit: intParam(1, 100).optional().default(20),
});

export const idParamSchema = z.object({ id: objectId });

export { escapeRegex };
