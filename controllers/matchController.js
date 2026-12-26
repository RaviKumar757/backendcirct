
const Match = require("../models/Match");
const Ball = require("../models/Ball");

// Get all matches
const getMatches = async (req, res) => {
    try {
        const matches = await Match.find().sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: matches.length,
            matches
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Get single match
const getMatchById = async (req, res) => {
    try {
        const match = await Match.findOne({
            matchId: req.params.id
        });

        if (!match) {
            return res.status(404).json({
                success: false,
                message: "Match not found"
            });
        }

        return res.status(200).json({
            success: true,
            match
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Get ball-by-ball history
const getMatchBalls = async (req, res) => {
    try {
        const { id } = req.params;

        const since = req.query.since === undefined
            ? 0
            : Number(req.query.since);

        if (!Number.isSafeInteger(since) || since < 0) {
            return res.status(400).json({
                success: false,
                message: "since must be a non-negative integer"
            });
        }

        const match = await Match.findOne({ matchId: id });

        if (!match) {
            return res.status(404).json({
                success: false,
                message: "Match not found"
            });
        }

        const balls = await Ball.find({
            matchId: id,
            seq: { $gt: since }
        })
            .sort({ seq: 1 })
            .lean();

        return res.status(200).json({ balls });

    } catch (error) {
        console.error("Get Match Balls Error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch match balls"
        });
    }
};

module.exports = {
    getMatches,
    getMatchById,
    getMatchBalls
};
