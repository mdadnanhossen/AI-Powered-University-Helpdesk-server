import { z } from "zod";
import { departmentEnum, semesterEnum } from "./enums.js";
import { trimmedString } from "./common.js";

/**
 * PUT /api/profile — students edit their own profile fields only.
 * `role` and `email` are intentionally absent: role is server-assigned, email
 * belongs to Better Auth.
 */
export const updateProfileSchema = z
  .object({
    name: trimmedString(2, 100).optional(),
    department: departmentEnum.optional(),
    semester: semesterEnum.optional(),
    studentId: trimmedString(3, 30).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s()]{5,20}$/, "must be a valid phone number")
      .optional()
      .or(z.literal("")),
    bio: z.string().trim().max(500).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });
