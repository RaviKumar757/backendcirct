
const Ball = require("../models/Ball");

// GET /api/matches/:id/balls?since=2834
const getBalls = async (req, res, next) => {
    try {
        const { id } = req.params;

        const since = req.query.since === undefined
            ? 0
            : Number(req.query.since);

        // Validate sequence number
        if (
            !Number.isSafeInteger(since) ||
            since < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid sequence number"
            });
        }

        // Fetch every ball after the given sequence
        const balls = await Ball.find({
            matchId: id,
            seq: { $gt: since }
        })
            .sort({ seq: 1 })
            .lean();

        return res.status(200).json({
            balls
        });

    } catch (error) {
        next(error);
    }
};

module.exports = {
    getBalls
};
