
const mongoose = require("mongoose");

let isConnecting = false;

// MongoDB connection events
mongoose.connection.on("connected", () => {
    console.log("MongoDB Connected Successfully");
});

mongoose.connection.on("disconnected", () => {
    console.log("MongoDB Disconnected. Reconnecting...");
});

mongoose.connection.on("error", (error) => {
    console.error("MongoDB Error:", error.message);
});

// Wait before retry
const wait = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

// Connect with automatic retry
const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return true;
    }

    if (isConnecting) {
        return;
    }

    isConnecting = true;

    let retryCount = 0;

    while (mongoose.connection.readyState !== 1) {
        try {
            if (!process.env.MONGO_URI) {
                throw new Error("MONGO_URI is missing in .env");
            }

            retryCount++;

            console.log(
                `Connecting to MongoDB... Attempt ${retryCount}`
            );

            await mongoose.connect(process.env.MONGO_URI, {
                serverSelectionTimeoutMS: 10000,
                connectTimeoutMS: 10000,
                socketTimeoutMS: 45000,
                maxPoolSize: 10,
                minPoolSize: 0
            });

            return true;

        } catch (error) {
            console.error(
                "MongoDB Connection Failed:",
                error.message
            );

            const retryDelay = Math.min(
                5000 * Math.pow(2, Math.min(retryCount - 1, 3)),
                30000
            );

            console.log(
                `Retrying MongoDB connection in ${retryDelay / 1000} seconds...`
            );

            await wait(retryDelay);
        }
    }

    return true;
};

module.exports = connectDB;
