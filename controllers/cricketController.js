
const { getCurrentMatches } = require("../services/cricketApi");
const Match = require("../models/Match");

// Fetch API matches and save them in MongoDB
const syncMatches = async (io) => {
    const matches = await getCurrentMatches();

    let savedCount = 0;

    for (const item of matches) {

        // Safety: Never sync an external match with demo ID
        if (!item.id || item.id === "demo") {
            continue;
        }

        const matchData = {
            matchId: item.id,
            title: item.name,

            team1: {
                name: item.teams?.[0] || "Team 1",
                shortName: item.teamInfo?.[0]?.shortname || ""
            },

            team2: {
                name: item.teams?.[1] || "Team 2",
                shortName: item.teamInfo?.[1]?.shortname || ""
            },

            matchType: item.matchType,
            venue: item.venue,
            date: item.date,
            dateTimeGMT: item.dateTimeGMT,

            inningsScores: (item.score || []).map(score => ({
                runs: score.r ?? 0,
                wickets: score.w ?? 0,
                overs: score.o ?? "0",
                inning: score.inning || ""
            })),

            status: item.matchEnded
                ? "completed"
                : item.matchStarted
                    ? "live"
                    : "upcoming",

            source: "cricketdata"
        };

        // Update existing match or create a new match
        const savedMatch = await Match.findOneAndUpdate(
            {
                matchId: item.id,
                source: "cricketdata"
            },
            {
                $set: matchData
            },
            {
                upsert: true,
                new: true,
                runValidators: true,
                setDefaultsOnInsert: true
            }
        );

        savedCount++;

        // Broadcast score update
        if (io && savedMatch) {
            io.to(`match:${item.id}`).emit("scoreUpdate", {
                matchId: item.id,
                match: savedMatch
            });
        }
    }

    console.log(`Matches Synced: ${savedCount}`);

    return {
        totalMatches: matches.length,
        savedMatches: savedCount,
        matches
    };
};


// Get matches from CricketData API
const getLiveMatches = async (req, res) => {
    try {
        const io = req.app.get("io");

        const result = await syncMatches(io);

        return res.status(200).json({
            success: true,
            message: "Matches fetched and saved successfully",
            ...result
        });

    } catch (error) {
        console.error("Cricket Controller Error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch cricket matches",
            error: error.message
        });
    }
};


module.exports = {
    getLiveMatches,
    syncMatches
};
