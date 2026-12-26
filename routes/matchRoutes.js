
const express = require("express");
const router = express.Router();

const {
    getMatches,
    getMatchById,
    getMatchBalls
} = require("../controllers/matchController");

router.get("/", getMatches);

// Ball history route
router.get("/:id/balls", getMatchBalls);

// Single match route
router.get("/:id", getMatchById);

module.exports = router;
