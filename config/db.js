const dns = require("node:dns");
const mongoose = require("mongoose");

// Local DNS: only when LOCAL_DNS_SERVER is configured
if (process.env.LOCAL_DNS_SERVER) {
  dns.setServers([process.env.LOCAL_DNS_SERVER]);
  console.log("Local Custom DNS enabled");
}

const BASE_DELAY = 5000;
const MAX_DELAY = 30000;

let connectionPromise = null;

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

const connectWithRetry = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing");
  }

  let attempt = 0;

  while (mongoose.connection.readyState !== 1) {
    try {
      attempt++;
      console.log(`Connecting to MongoDB... Attempt ${attempt}`);

      await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 15000,
        connectTimeoutMS: 15000,
        socketTimeoutMS: 45000,
        maxPoolSize: 10,
        minPoolSize: 0,
      });

      console.log("MongoDB Connection Successful");
      return true;
    } catch (error) {
      console.error("MongoDB Connection Failed:", error.message);

      const retryDelay = Math.min(
        BASE_DELAY * Math.pow(2, Math.min(attempt - 1, 3)),
        MAX_DELAY
      );

      console.log(`Retrying in ${retryDelay / 1000} seconds...`);
      await wait(retryDelay);
    }
  }

  return true;
};

const connectDB = () => {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(true);
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = connectWithRetry().finally(() => {
    connectionPromise = null;
  });

  return connectionPromise;
};

module.exports = connectDB;