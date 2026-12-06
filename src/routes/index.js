import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { requireRole } from "../services/profileService.js";
import * as health from "../controllers/healthController.js";
import * as profile from "../controllers/profileController.js";
import * as faq from "../controllers/faqController.js";
import * as ticket from "../controllers/ticketController.js";
import * as conversation from "../controllers/conversationController.js";
import * as feedback from "../controllers/feedbackController.js";
import { updateProfileSchema } from "../validators/profileValidator.js";
import {
  createFaqSchema,
  updateFaqSchema,
  listFaqsQuerySchema,
  idParamSchema as faqIdParam,
} from "../validators/faqValidator.js";
import {
  createTicketSchema,
  updateTicketSchema,
  statusUpdateSchema,
  assignSchema,
  listMyTicketsQuerySchema,
  listAllTicketsQuerySchema,
  idParamSchema as ticketIdParam,
} from "../validators/ticketValidator.js";
import {
  createConversationSchema,
  updateConversationSchema,
  createMessageSchema,
  listMessagesQuerySchema,
  listConversationsQuerySchema,
  idParamSchema as conversationIdParam,
} from "../validators/conversationValidator.js";
import {
  createFeedbackSchema,
  listFeedbackQuerySchema,
} from "../validators/feedbackValidator.js";

const router = Router();

/** Wrap async handlers so rejections reach the centralized error handler. */
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------------------------------------------------------------- health
router.get("/health", h(health.getHealth));

// ---------------------------------------------------------------- profile
router.get(
  "/profile",
  requireAuth,
  h(profile.getProfile)
);
router.put(
  "/profile",
  requireAuth,
  validate(updateProfileSchema, "body"),
  h(profile.updateProfile)
);

// ---------------------------------------------------------------- faqs
// Public read (optionalAuth lets staff see unpublished via query flag).
router.get(
  "/faqs",
  optionalAuth,
  validate(listFaqsQuerySchema, "query"),
  h(faq.listFaqs)
);
router.get(
  "/faqs/:id",
  optionalAuth,
  validate(faqIdParam, "params"),
  h(faq.getFaq)
);
// Management is staff/admin only.
router.post(
  "/faqs",
  requireAuth,
  requireRole("staff", "admin"),
  validate(createFaqSchema, "body"),
  h(faq.createFaq)
);
router.put(
  "/faqs/:id",
  requireAuth,
  requireRole("staff", "admin"),
  validate(faqIdParam, "params"),
  validate(updateFaqSchema, "body"),
  h(faq.updateFaq)
);
router.delete(
  "/faqs/:id",
  requireAuth,
  requireRole("staff", "admin"),
  validate(faqIdParam, "params"),
  h(faq.deleteFaq)
);

// ---------------------------------------------------------------- tickets
router.post(
  "/tickets",
  requireAuth,
  validate(createTicketSchema, "body"),
  h(ticket.createTicket)
);
router.get(
  "/tickets/my",
  requireAuth,
  validate(listMyTicketsQuerySchema, "query"),
  h(ticket.listMyTickets)
);
// Note: static path "/my" is registered before "/:id".
router.get(
  "/tickets",
  requireAuth,
  requireRole("staff", "admin"),
  validate(listAllTicketsQuerySchema, "query"),
  h(ticket.listAllTickets)
);
router.get(
  "/tickets/:id",
  requireAuth,
  validate(ticketIdParam, "params"),
  h(ticket.getTicket)
);
router.put(
  "/tickets/:id",
  requireAuth,
  validate(ticketIdParam, "params"),
  validate(updateTicketSchema, "body"),
  h(ticket.updateTicket)
);
router.patch(
  "/tickets/:id/status",
  requireAuth,
  requireRole("staff", "admin"),
  validate(ticketIdParam, "params"),
  validate(statusUpdateSchema, "body"),
  h(ticket.updateTicketStatus)
);
router.patch(
  "/tickets/:id/assign",
  requireAuth,
  requireRole("staff", "admin"),
  validate(ticketIdParam, "params"),
  validate(assignSchema, "body"),
  h(ticket.assignTicket)
);

// ---------------------------------------------------------------- conversations
router.get(
  "/conversations",
  requireAuth,
  validate(listConversationsQuerySchema, "query"),
  h(conversation.listConversations)
);
router.post(
  "/conversations",
  requireAuth,
  validate(createConversationSchema, "body"),
  h(conversation.createConversation)
);
router.get(
  "/conversations/:id",
  requireAuth,
  validate(conversationIdParam, "params"),
  h(conversation.getConversation)
);
router.put(
  "/conversations/:id",
  requireAuth,
  validate(conversationIdParam, "params"),
  validate(updateConversationSchema, "body"),
  h(conversation.updateConversation)
);
router.delete(
  "/conversations/:id",
  requireAuth,
  validate(conversationIdParam, "params"),
  h(conversation.deleteConversation)
);
router.get(
  "/conversations/:id/messages",
  requireAuth,
  validate(conversationIdParam, "params"),
  validate(listMessagesQuerySchema, "query"),
  h(conversation.listMessages)
);
router.post(
  "/conversations/:id/messages",
  requireAuth,
  validate(conversationIdParam, "params"),
  validate(createMessageSchema, "body"),
  h(conversation.createMessage)
);

// ---------------------------------------------------------------- feedback
router.post(
  "/feedback",
  requireAuth,
  validate(createFeedbackSchema, "body"),
  h(feedback.createFeedback)
);
router.get(
  "/feedback/my",
  requireAuth,
  validate(listFeedbackQuerySchema, "query"),
  h(feedback.listMyFeedback)
);

export default router;
