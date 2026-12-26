
const { generateGroqText } = require("../services/groqService");

const USER_COOLDOWN = 15 * 1000;
const MAX_QUESTION_LENGTH = 500;

const userRequestTimes = new Map();
const activeRequests = new Set();

const askAI = async (req, res) => {
    const clientId = String(
        req.user?.userId ||
        req.user?._id ||
        req.ip ||
        req.socket?.remoteAddress ||
        "anonymous"
    );

    try {
        const { question, matchContext } = req.body || {};

        // Validate question
        if (!question || typeof question !== "string" || !question.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please enter your question"
            });
        }

        const cleanQuestion = question.trim();

        if (cleanQuestion.length > MAX_QUESTION_LENGTH) {
            return res.status(400).json({
                success: false,
                message: "Question must be under 500 characters"
            });
        }

        // Check Groq API configuration
        if (!process.env.GROQ_API_KEY) {
            return res.status(503).json({
                success: false,
                message: "Groq API key is missing in .env"
            });
        }

        const now = Date.now();
        const lastRequest = userRequestTimes.get(clientId) || 0;

        // Prevent duplicate requests
        if (activeRequests.has(clientId)) {
            return res.status(429).json({
                success: false,
                message: "Your previous AI request is still processing."
            });
        }

        // 15-second cooldown
        if (now - lastRequest < USER_COOLDOWN) {
            return res.status(429).json({
                success: false,
                message: "Please wait 15 seconds before asking again."
            });
        }

        userRequestTimes.set(clientId, now);
        activeRequests.add(clientId);

        try {
            const answer = await generateGroqText({
                systemInstruction: `You are Krikbuzz AI, a helpful cricket assistant.

Answer cricket questions in simple language.
Use the provided match information when available.
Never invent live scores or match statistics.
If information is unavailable, clearly say so.
Keep answers clear and concise.`,

                prompt: `
Match Information:
${JSON.stringify(matchContext || "Not provided")}

User Question:
${cleanQuestion}
`,

                temperature: 0.5,
                maxOutputTokens: 250
            });

            if (!answer) {
                return res.status(502).json({
                    success: false,
                    message: "AI returned an empty response. Please try again."
                });
            }

            return res.status(200).json({
                success: true,
                answer
            });

        } finally {
            activeRequests.delete(clientId);
        }

    } catch (error) {
        console.error("Krikbuzz Groq AI Error:", error);

        const errorMessage = String(
            error.message || ""
        );

        if (
            error.status === 429 ||
            error.code === 429 ||
            /rate_limit|quota|too many requests/i.test(errorMessage)
        ) {
            return res.status(429).json({
                success: false,
                message: "Groq API limit reached. Please try again later."
            });
        }

        if (
            error.status === 401 ||
            error.status === 403 ||
            /invalid_api_key|authentication|permission_denied/i.test(errorMessage)
        ) {
            return res.status(503).json({
                success: false,
                message: "Groq API authentication failed. Check your API key."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Groq AI response failed. Please try again."
        });
    }
};

module.exports = { askAI };
