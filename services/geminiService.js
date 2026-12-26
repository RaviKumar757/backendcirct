
let geminiClient = null;

const getGeminiClient = async () => {
    if (!process.env.GEMINI_API_KEY) {
        throw new Error("GEMINI_API_KEY is missing in .env");
    }

    if (!geminiClient) {
        const { GoogleGenAI } = await import("@google/genai");

        geminiClient = new GoogleGenAI({
            apiKey: process.env.GEMINI_API_KEY
        });
    }

    return geminiClient;
};

// Common Gemini text generation function
const generateGeminiText = async ({
    systemInstruction,
    prompt,
    temperature = 0.7,
    maxOutputTokens = 300
}) => {
    const ai = await getGeminiClient();

    const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || "gemini-3.8-flash",

        contents: prompt,

        config: {
            systemInstruction,
            temperature,
            maxOutputTokens
        }
    });

    return response.text?.trim() || "";
};

module.exports = { generateGeminiText };
