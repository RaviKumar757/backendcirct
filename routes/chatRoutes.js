
const express = require("express");
const { rateLimit } = require("express-rate-limit");

const router = express.Router();

const {
  sendMessage,
  getChatHistory
} = require("../controllers/chatController");

const authMiddleware = require("../middleware/authMiddleware");

// Maximum 5 messages in 10 seconds per user
const chatLimiter = rateLimit({
  windowMs: 10 * 1000,
  limit: 5,
  keyGenerator: (req) => String(req.user.userId),
  standardHeaders: true,
  legacyHeaders: false,

  handler: (req, res) => {
    return res.status(429).json({
      success: false,
      message: "Too many messages. Please wait before sending again."
    });
  }
});

// Send message (Login required)
router.post(
  "/:id/chat",
  authMiddleware,
  chatLimiter,
  sendMessage
);

// Get chat history
router.get(
  "/:id/chat",
  getChatHistory
);

module.exports = router;

