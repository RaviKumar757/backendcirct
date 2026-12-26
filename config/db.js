
const mongoose = require("mongoose");

let isConnecting = false;

mongoose.connection.on("connected", () => {
    console.log("MongoDB Connected Successfully");
});

mongoose.connection.on("disconnected", () => {
    console.log("MongoDB Disconnected");
});

mongoose.connection.on("error", (error) => {
    console.error("MongoDB Error:", error.message);
});

const wait = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return true;
    }

    if (isConnecting) {
        return false;
    }

    isConnecting = true;

    let retryCount = 0;

    try {
        while (mongoose.connection.readyState !== 1) {
            try {
                if (!process.env.MONGO_URI) {
                    throw new Error("MONGO_URI is missing");
                }

                retryCount++;

                console.log(
                    `Connecting to MongoDB... Attempt ${retryCount}`
                );

                await mongoose.connect(process.env.MONGO_URI, {
                    serverSelectionTimeoutMS: 15000,
                    connectTimeoutMS: 15000,
                    socketTimeoutMS: 45000,
                    maxPoolSize: 10,
                    minPoolSize: 0
                });

                console.log("MongoDB connection successful");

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
                    `Retrying in ${retryDelay / 1000} seconds...`
                );

                await wait(retryDelay);
            }
        }

        return true;

    } finally {
        isConnecting = false;
    }
};

module.exports = connectDB;
