
const { generateGeminiText } = require("./geminiService");

let nextAllowedTime = 0;
let dailyLimitResetAt = 0;

const COMMENTARY_COOLDOWN = 60 * 1000;
const DAILY_LIMIT_COOLDOWN = 24 * 60 * 60 * 1000;

const generateCommentary = async (ball, match) => {
    const fallback = ball.commentary || "Delivery completed.";

    try {
        const now = Date.now();

        // Daily quota pause
        if (now < dailyLimitResetAt) {
            return fallback;
        }

        const runs = Number(ball.totalRuns || 0);

        // AI only for boundaries and wickets
        const importantEvent =
            ball.isWicket || runs === 4 || runs === 6;

        if (!importantEvent) {
            return fallback;
        }

        // One AI request per cooldown period
        if (now < nextAllowedTime) {
            return fallback;
        }

        // Set cooldown before API request
        nextAllowedTime = now + COMMENTARY_COOLDOWN;

        const commentary = await generateGeminiText({
            systemInstruction: `You are Krikbuzz AI, a professional cricket commentator.

Generate one short, exciting cricket commentary line.
Use ONLY the ball and match information provided.
Never invent player actions, statistics or match events.
Keep the commentary simple and natural.
Maximum 20 words.
Return only the commentary line.`,

            prompt: JSON.stringify({
                match: match?.title,
                innings: ball.innings,
                over: ball.over,
                ball: ball.ball,
                batsman: ball.batsman,
                bowler: ball.bowler,
                runs: ball.runs,
                extras: ball.extras,
                totalRuns: ball.totalRuns,
                isWicket: ball.isWicket,
                wicketType: ball.wicketType
            }),

            temperature: 0.5,
            maxOutputTokens: 60
        });

        return commentary || fallback;

    } catch (error) {
        const errorMessage = String(error.message || "");

        console.error("Commentary AI Error:", errorMessage);

        // Detect Gemini quota errors
        if (
            error.status === 429 ||
            error.code === 429 ||
            /RESOURCE_EXHAUSTED|quota exceeded|requests per day|RPD/i.test(errorMessage)
        ) {
            if (/RPD|requests per day|per day|RESOURCE_EXHAUSTED/i.test(errorMessage)) {
                dailyLimitResetAt = Date.now() + DAILY_LIMIT_COOLDOWN;

                console.log(
                    "Gemini daily quota reached. Commentary AI paused for 24 hours."
                );
            } else {
                nextAllowedTime = Date.now() + COMMENTARY_COOLDOWN;
            }
        } else {
            // Avoid repeated requests during temporary errors
            nextAllowedTime = Date.now() + COMMENTARY_COOLDOWN;
        }

        return fallback;
    }
};

module.exports = { generateCommentary };
