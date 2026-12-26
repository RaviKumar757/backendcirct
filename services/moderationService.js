
const blockedWords = [
    // English abusive language
    "fuck",
    "fucking",
    "shit",
    "bitch",
    "bastard",
    "asshole",
    "motherfucker",
    "idiot",
    "moron",

    // Common Hindi / Hinglish abusive language
    "madarchod",
    "behenchod",
    "bhosdike",
    "chutiya",
    "harami",
    "gandu",
    "kamina"
];

const moderateMessage = async (message) => {
    try {
        if (typeof message !== "string" || !message.trim()) {
            return false;
        }

        const normalizedMessage = message
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s]/gu, " ")
            .replace(/\s+/g, " ")
            .trim();

        const words = normalizedMessage.split(" ");

        // Block messages containing listed abusive words
        const containsAbuse = words.some((word) =>
            blockedWords.includes(word)
        );

        if (containsAbuse) {
            return false;
        }

        // Block explicit threats
        const threatPatterns = [
            /\b(i will|i am going to|gonna)\s+(kill|hurt|attack)\b/,
            /\b(kill|hurt|attack)\s+(you|him|her|them)\b/
        ];

        const containsThreat = threatPatterns.some((pattern) =>
            pattern.test(normalizedMessage)
        );

        if (containsThreat) {
            return false;
        }

        return true;

    } catch (error) {
        console.error("Moderation Error:", error.message);

        // Unexpected moderation error should not block every message
        return true;
    }
};

module.exports = { moderateMessage };
