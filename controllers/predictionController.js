
const Prediction = require("../models/Prediction");
const Match = require("../models/Match");

// Submit Prediction
const submitPrediction = async (req, res) => {
    try {
        const { id } = req.params;
        const { innings, over, bucket } = req.body;

        // 1. Validate input
        if (
            !Number.isInteger(innings) ||
            innings < 1 ||
            !Number.isInteger(over) ||
            over < 0 ||
            !["0-5", "6-10", "11+"].includes(bucket)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid prediction data"
            });
        }

        // 2. Check match
        const match = await Match.findOne({
            matchId: id
        });

        if (!match) {
            return res.status(404).json({
                success: false,
                message: "Match not found"
            });
        }

        if (match.status !== "live") {
            return res.status(400).json({
                success: false,
                message: "Match is not live"
            });
        }

        // 3. Check current innings
        if (innings !== match.currentInnings) {
            return res.status(400).json({
                success: false,
                message: "Invalid innings"
            });
        }

        // 4. Prediction allowed only before first ball of an over
        const legalBalls = match.score.legalBalls || 0;
        const currentOver = Math.floor(legalBalls / 6);

        if (
            over !== currentOver ||
            legalBalls % 6 !== 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Prediction is closed for this over"
            });
        }

        // 5. Check duplicate prediction
        const existingPrediction = await Prediction.findOne({
            matchId: id,
            userId: req.user._id,
            innings,
            over
        });

        if (existingPrediction) {
            return res.status(409).json({
                success: false,
                message: "Prediction already submitted for this over"
            });
        }

        // 6. Save prediction
        const prediction = await Prediction.create({
            matchId: id,
            userId: req.user._id,
            innings,
            over,
            bucket
        });

        return res.status(201).json({
            success: true,
            message: "Prediction submitted successfully",
            prediction
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Prediction already submitted"
            });
        }

        console.error("Prediction Error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Server error"
        });
    }
};

// Get Match Leaderboard
const getLeaderboard = async (req, res) => {
    try {
        const { id } = req.params;

        const leaderboard = await Prediction.aggregate([
            {
                $match: {
                    matchId: id,
                    isScored: true
                }
            },
            {
                $group: {
                    _id: "$userId",
                    points: { $sum: "$points" },
                    totalPredictions: { $sum: 1 },
                    correctPredictions: {
                        $sum: {
                            $cond: [
                                { $gt: ["$points", 0] },
                                1,
                                0
                            ]
                        }
                    }
                }
            },
            {
                $lookup: {
                    from: "users",
                    localField: "_id",
                    foreignField: "_id",
                    as: "user"
                }
            },
            {
                $unwind: "$user"
            },
            {
                $project: {
                    _id: 0,
                    userId: "$_id",
                    name: "$user.name",
                    points: 1,
                    totalPredictions: 1,
                    correctPredictions: 1
                }
            },
            {
                $sort: {
                    points: -1,
                    correctPredictions: -1
                }
            }
        ]);

        const rankedLeaderboard = leaderboard.map(
            (user, index) => ({
                rank: index + 1,
                ...user
            })
        );

        return res.status(200).json({
            success: true,
            leaderboard: rankedLeaderboard
        });

    } catch (error) {
        console.error("Leaderboard Error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch leaderboard"
        });
    }
};

module.exports = {
    submitPrediction,
    getLeaderboard
};
