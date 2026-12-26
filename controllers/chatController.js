
const Chat = require("../models/Chat");
const Match = require("../models/Match");
const User = require("../models/User");
const { moderateMessage } = require("../services/moderationService");

// Send Chat Message
const sendMessage = async (req, res) => {
  try {
    const { id: matchId } = req.params;
    const { text } = req.body || {};

    if (typeof text !== "string" || !text.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message is required"
      });
    }

    const cleanText = text.trim();

    if (cleanText.length > 300) {
      return res.status(400).json({
        success: false,
        message: "Message cannot exceed 300 characters"
      });
    }

    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const [match, user] = await Promise.all([
      Match.findOne({ matchId }),
      User.findById(userId).select("name role")
    ]);

    if (!match) {
      return res.status(404).json({
        success: false,
        message: "Match not found"
      });
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found"
      });
    }

    // AI moderation
    const isSafe = await moderateMessage(cleanText);

    if (!isSafe) {
      return res.status(422).json({
        success: false,
        message: "Message blocked by AI moderation"
      });
    }

    // Save message in MongoDB
    const chat = await Chat.create({
      matchId,
      userId: user._id,
      userName: user.name,
      text: cleanText
    });

    // Send message to connected fans
    const io = req.app.get("io");

    if (io) {
      io.to(`match:${matchId}`).emit("newChatMessage", {
        _id: chat._id,
        matchId: chat.matchId,
        userId: chat.userId,
        userName: chat.userName,
        text: chat.text,
        createdAt: chat.createdAt
      });
    }

    return res.status(201).json({
      success: true,
      message: "Chat message sent",
      chat
    });

  } catch (error) {
    console.error("Send Chat Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to send chat message"
    });
  }
};


// Get Chat History
const getChatHistory = async (req, res) => {
  try {
    const { id: matchId } = req.params;

    const match = await Match.findOne({ matchId });

    if (!match) {
      return res.status(404).json({
        success: false,
        message: "Match not found"
      });
    }

    const chats = await Chat.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json({
      success: true,
      total: chats.length,
      chats: chats.reverse()
    });

  } catch (error) {
    console.error("Chat History Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch chat history"
    });
  }
};

module.exports = {
  sendMessage,
  getChatHistory
};
