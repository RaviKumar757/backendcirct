
const mongoose = require("mongoose");

const matchSchema = new mongoose.Schema({
    matchId: {
        type: String,
        required: true,
        unique: true
    },

    title: {
        type: String,
        required: true
    },

    team1: {
        name: { type: String, required: true },
        shortName: String
    },

    team2: {
        name: { type: String, required: true },
        shortName: String
    },

    // Current innings scoreboard
    score: {
        runs: { type: Number, default: 0 },
        wickets: { type: Number, default: 0 },
        legalBalls: { type: Number, default: 0 }
    },

    // T20 innings management
    currentInnings: {
        type: Number,
        default: 1
    },

    target: {
        type: Number,
        default: null
    },

    // Atomic ball sequence counter
    nextBallSeq: {
        type: Number,
        default: 0,
        min: 0
    },

    // Store both innings
    inningsScores: [{
        inningsNumber: Number,
        runs: Number,
        wickets: Number,
        overs: String,
        inning: String
    }],

    matchType: String,
    venue: String,
    date: String,
    dateTimeGMT: String,

    status: {
        type: String,
        enum: ["upcoming", "live", "completed"],
        default: "upcoming"
    },

    source: {
        type: String,
        enum: ["demo", "rapidapi", "cricketdata"],
        default: "demo"
    }

}, { timestamps: true });

module.exports = mongoose.model("Match", matchSchema);
