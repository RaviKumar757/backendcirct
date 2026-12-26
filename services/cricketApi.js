
const getCurrentMatches = async () => {
    try {
        const apiKey = process.env.CRICKET_API_KEY;

        if (!apiKey) {
            throw new Error("Cricket API key is missing");
        }

        const url = new URL(
            "https://api.cricapi.com/v1/currentMatches"
        );

        url.searchParams.set("apikey", apiKey);
        url.searchParams.set("offset", "0");

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error(`Cricket API error: ${response.status}`);
        }

        const result = await response.json();

        if (result.status !== "success") {
            throw new Error(
                result.reason || "Failed to fetch matches"
            );
        }

        // Find Jammu and Kashmir match for debugging
        const selectedMatch = result.data?.find((match) =>
            match.name?.includes("Jammu and Kashmir")
        );

        console.log("MATCH ID:", selectedMatch?.id);
        console.log("FANTASY ENABLED:", selectedMatch?.fantasyEnabled);

        // Log original API score
        console.log(
            "CRICKET API RAW SCORE:",
            JSON.stringify(selectedMatch?.score, null, 2)
        );

        return result.data;

    } catch (error) {
        console.log("Cricket API Error:", error.message);
        throw error;
    }
};

module.exports = { getCurrentMatches };
