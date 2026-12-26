
const mongoose = require("mongoose");

const ballSchema = new mongoose.Schema({

    matchId: {
        type: String,
        required: true
    },

    seq: {
        type: Number,
        required: true
    },

    innings: {
        type: Number,
        default: 1
    },

    over: {
        type: Number,
        required: true
    },

    ball: {
        type: Number,
        required: true
    },

    batsman: String,

    bowler: String,

    runs: {
        type: Number,
        default: 0
    },

    extras: {
        type: Number,
        default: 0
    },

    totalRuns: {
        type: Number,
        default: 0
    },

    isLegal: {
        type: Boolean,
        default: true
    },

    isWicket: {
        type: Boolean,
        default: false
    },

    wicketType: String,

    commentary: String

}, { timestamps: true });

// Every match has a unique sequence number per ball
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

module.exports = mongoose.model("Ball", ballSchema);
