
const dns = require("node:dns");
const mongoose = require("mongoose");

// 1. DNS Configuration
if (process.env.LOCAL_DNS_SERVER) {
    dns.setServers([process.env.LOCAL_DNS_SERVER]);
    console.log("Custom DNS enabled:", process.env.LOCAL_DNS_SERVER);
}

// 2. Configuration
const BASE_DELAY = 2000;
const MAX_DELAY = 15000;

let connectionPromise = null;

// 3. MongoDB Events
mongoose.connection.on("connected", () => {
    console.log("MongoDB Connected Successfully");
});

mongoose.connection.on("disconnected", () => {
    console.log("MongoDB Disconnected");
});

mongoose.connection.on("error", (error) => {
    console.error("MongoDB Error:", error.message);
});

// 4. Wait Function
const wait = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

// 5. Connection with Infinite Retry
const connectWithRetry = async () => {

    if (!process.env.MONGO_URI) {
        throw new Error("MONGO_URI is missing in .env file");
    }

    let attempt = 0;

    while (mongoose.connection.readyState !== 1) {
        attempt++;

        try {
            console.log(`Connecting to MongoDB... Attempt ${attempt}`);

            await mongoose.connect(process.env.MONGO_URI, {
                serverSelectionTimeoutMS: 10000,
                connectTimeoutMS: 10000,
                socketTimeoutMS: 45000,
                maxPoolSize: 10,
                minPoolSize: 0
            });

            console.log("MongoDB Connection Successful");

            return true;

        } catch (error) {

            console.error(
                "MongoDB Connection Failed:",
                error.message
            );

            const retryDelay = Math.min(
                BASE_DELAY * Math.pow(2, Math.min(attempt - 1, 3)),
                MAX_DELAY
            );

            console.log(
                `Retrying in ${retryDelay / 1000} seconds...`
            );

            await wait(retryDelay);
        }
    }

    return true;
};

// 6. Main Connection Function
const connectDB = () => {

    if (mongoose.connection.readyState === 1) {
        return Promise.resolve(true);
    }

    if (connectionPromise) {
        return connectionPromise;
    }

    connectionPromise = connectWithRetry()
        .finally(() => {
            connectionPromise = null;
        });

    return connectionPromise;
};

// 7. Export
module.exports = connectDB;
