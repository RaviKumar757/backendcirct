
const express = require("express");
const router = express.Router();

const {
    submitPrediction,
    getLeaderboard
} = require("../controllers/predictionController");

const authMiddleware = require("../middleware/authMiddleware");

// Submit prediction (Login required)
router.post(
    "/:id/predictions",
    authMiddleware,
    submitPrediction
);

// Get match leaderboard
router.get(
    "/:id/leaderboard",
    getLeaderboard
);

module.exports = router;
