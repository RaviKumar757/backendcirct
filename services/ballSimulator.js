
const Match = require("../models/Match");
const Ball = require("../models/Ball");

const { generateCommentary } = require("./commentaryService");

const MAX_OVERS = 20;
const MAX_BALLS = MAX_OVERS * 6;
const MAX_WICKETS = 10;

// Create or reset demo match
const createDemoMatch = async () => {
    let match = await Match.findOne({ matchId: "demo" });

    if (!match) {
        match = await Match.create({
            matchId: "demo",
            title: "Team India vs Australia - Live Demo",
            team1: { name: "India", shortName: "IND" },
            team2: { name: "Australia", shortName: "AUS" },
            score: {
                runs: 0,
                wickets: 0,
                legalBalls: 0
            },
            currentInnings: 1,
            target: null,
            nextBallSeq: 0,
            inningsScores: [],
            matchType: "T20",
            venue: "Demo Cricket Stadium",
            status: "live",
            source: "demo"
        });

        console.log("Demo Match Created");
    }

    const lastBall = await Ball.findOne({
        matchId: "demo"
    })
        .sort({ seq: -1 })
        .select("seq")
        .lean();

    const highestSeq = lastBall?.seq || 0;

    await Match.updateOne(
        { matchId: "demo" },
        {
            $max: {
                nextBallSeq: highestSeq
            }
        }
    );

    match = await Match.findOne({ matchId: "demo" });

    // Restart completed demo match
    if (match.status === "completed") {
        match.status = "live";

        match.score = {
            runs: 0,
            wickets: 0,
            legalBalls: 0
        };

        match.currentInnings = 1;
        match.target = null;
        match.inningsScores = [];

        await match.save();

        console.log("Completed Demo Match Reset Successfully");
    }

    console.log(
        `Ball sequence initialized: ${match.nextBallSeq}`
    );

    return match;
};

// Save innings score
const saveInningsScore = async (match) => {
    const inningsNumber = match.currentInnings;

    const existingIndex = match.inningsScores.findIndex(
        item => item.inningsNumber === inningsNumber
    );

    const inningsData = {
        inningsNumber,
        runs: match.score.runs,
        wickets: match.score.wickets,
        overs: `${Math.floor(match.score.legalBalls / 6)}.${match.score.legalBalls % 6}`,
        inning: inningsNumber === 1 ? "India" : "Australia"
    };

    if (existingIndex >= 0) {
        match.inningsScores[existingIndex] = inningsData;
    } else {
        match.inningsScores.push(inningsData);
    }
};

// Generate one demo ball
const generateDemoBall = async (io) => {
    const match = await Match.findOne({ matchId: "demo" });

    if (!match || match.status !== "live") {
        console.log("Demo match is not live");
        return null;
    }

    const currentInnings = match.currentInnings || 1;
    const legalBalls = match.score.legalBalls || 0;

    if (
        legalBalls >= MAX_BALLS ||
        match.score.wickets >= MAX_WICKETS
    ) {
        await finishInnings(match, io);
        return null;
    }

    // Atomic sequence allocation
    const sequenceMatch = await Match.findOneAndUpdate(
        {
            matchId: "demo",
            status: "live"
        },
        {
            $inc: { nextBallSeq: 1 }
        },
        {
            returnDocument: "after"
        }
    ).select("nextBallSeq");

    if (!sequenceMatch) return null;

    const seq = sequenceMatch.nextBallSeq;

    const over = Math.floor(legalBalls / 6);
    const ballNumber = (legalBalls % 6) + 1;

    const possibleRuns = [0, 1, 1, 2, 3, 4, 6];

    const runs = possibleRuns[
        Math.floor(Math.random() * possibleRuns.length)
    ];

    const isWicket = Math.random() < 0.05;

    const savedBall = await Ball.create({
        matchId: "demo",
        seq,
        innings: currentInnings,
        over,
        ball: ballNumber,
        batsman: "Demo Batsman",
        bowler: "Demo Bowler",
        runs,
        extras: 0,
        totalRuns: runs,
        isLegal: true,
        isWicket,
        wicketType: isWicket ? "bowled" : "",
        commentary: isWicket
            ? "OUT! The batsman is dismissed!"
            : `${runs} run${runs === 1 ? "" : "s"} scored!`
    });

    match.score.runs += runs;
    match.score.legalBalls += 1;

    if (isWicket) {
        match.score.wickets += 1;
    }

    await saveInningsScore(match);

    const targetReached =
        currentInnings === 2 &&
        match.score.runs >= match.target;

    const inningsFinished =
        match.score.legalBalls >= MAX_BALLS ||
        match.score.wickets >= MAX_WICKETS;

    if (targetReached) {
        match.status = "completed";
    } else if (inningsFinished) {
        if (currentInnings === 1) {
            match.target = match.score.runs + 1;
            match.currentInnings = 2;

            match.score = {
                runs: 0,
                wickets: 0,
                legalBalls: 0
            };

            console.log(`Second innings target: ${match.target}`);
        } else {
            match.status = "completed";
        }
    }

    await match.save();

    if (io) {
        io.to("match:demo").emit("newBall", {
            type: "ball",
            seq: savedBall.seq,
            ball: savedBall,
            match
        });

        io.to("match:demo").emit("scoreUpdate", {
            matchId: "demo",
            match
        });

        if (match.status === "completed") {
            io.to("match:demo").emit("matchCompleted", {
                matchId: "demo",
                match
            });
        }
    }

    console.log(
        `Sequence #${seq} | Innings ${currentInnings} | Ball ${over}.${ballNumber} | ${runs} runs`
    );

    // AI commentary in background
    (async () => {
        try {
            const commentary = await generateCommentary(
                savedBall,
                match
            );

            const updatedBall = await Ball.findOneAndUpdate(
                {
                    matchId: "demo",
                    seq
                },
                {
                    $set: { commentary }
                },
                {
                    returnDocument: "after"
                }
            );

            if (updatedBall && io) {
                io.to("match:demo").emit("ballCommentary", {
                    matchId: "demo",
                    seq,
                    commentary: updatedBall.commentary
                });
            }
        } catch (error) {
            console.error("Commentary Error:", error.message);
        }
    })();

    return savedBall;
};

// Finish innings
const finishInnings = async (match, io) => {
    await saveInningsScore(match);

    if (match.currentInnings === 1) {
        match.target = match.score.runs + 1;
        match.currentInnings = 2;

        match.score = {
            runs: 0,
            wickets: 0,
            legalBalls: 0
        };

        console.log(`Second innings started. Target: ${match.target}`);
    } else {
        match.status = "completed";
        console.log("Demo Match Completed");
    }

    await match.save();

    if (io) {
        io.to("match:demo").emit("scoreUpdate", {
            matchId: "demo",
            match
        });

        if (match.status === "completed") {
            io.to("match:demo").emit("matchCompleted", {
                matchId: "demo",
                match
            });
        }
    }
};

let simulatorInterval = null;
let isGenerating = false;

// Start simulator
const startBallSimulator = async (io) => {
    if (simulatorInterval) {
        console.log("Ball Simulator is already running");
        return;
    }

    await createDemoMatch();

    console.log("T20 Ball Simulator Started");
    console.log("Ball interval: 3 seconds");

    simulatorInterval = setInterval(async () => {
        console.log("SIMULATOR TICK:", new Date().toLocaleTimeString());

        if (isGenerating) {
            console.log("Previous ball is still generating...");
            return;
        }

        isGenerating = true;

        try {
            console.log("Calling generateDemoBall...");

            const result = await generateDemoBall(io);

            console.log(
                "Ball generation result:",
                result ? `Sequence ${result.seq}` : "No ball generated"
            );
        } catch (error) {
            console.error("Simulator Error:", error.stack || error.message);
        } finally {
            isGenerating = false;
        }
    }, 3000);
};

// Stop simulator
const stopBallSimulator = () => {
    if (simulatorInterval) {
        clearInterval(simulatorInterval);
        simulatorInterval = null;
        console.log("Ball Simulator Stopped");
    }
};

module.exports = {
    createDemoMatch,
    generateDemoBall,
    startBallSimulator,
    stopBallSimulator
};
