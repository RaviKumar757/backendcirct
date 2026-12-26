
const Groq = require("groq-sdk");

const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY
});

const generateGroqText = async ({
    systemInstruction,
    prompt,
    temperature = 0.7,
    maxOutputTokens = 300
}) => {
    if (!process.env.GROQ_API_KEY) {
        throw new Error("GROQ_API_KEY is missing in .env");
    }

    const response = await groq.chat.completions.create({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
        messages: [
            {
                role: "system",
                content: systemInstruction
            },
            {
                role: "user",
                content: prompt
            }
        ],
        temperature,
        max_tokens: maxOutputTokens
    });

    return response.choices[0]?.message?.content?.trim() || "";
};

module.exports = { generateGroqText };
