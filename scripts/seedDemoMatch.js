
require("dotenv").config();

const connectDB = require("../config/db");
const Match = require("../models/Match");

const createDemoMatch = async () => {
    try {
        await connectDB();

        const existingMatch = await Match.findOne({
            matchId: "demo"
        });

        if (existingMatch) {
            console.log("Demo match already exists");
            process.exit(0);
        }

        await Match.create({
            matchId: "demo",
            title: "India vs Australia - Demo Match",

            team1: {
                name: "India",
                shortName: "IND"
            },

            team2: {
                name: "Australia",
                shortName: "AUS"
            },

            score: {
                runs: 0,
                wickets: 0,
                legalBalls: 0
            },

            status: "live",
            source: "demo"
        });

        console.log("Demo Match Created Successfully");

        process.exit(0);

    } catch (error) {
        console.log("Seed Error:", error.message);
        process.exit(1);
    }
};

createDemoMatch();
