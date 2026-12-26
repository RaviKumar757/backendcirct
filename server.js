
"use strict";

// ==========================================
// 1. ENVIRONMENT CONFIGURATION
// ==========================================

require("dotenv").config();

const dns = require("node:dns");

// Local DNS only (never use local DNS on Render)
if (
    process.env.NODE_ENV !== "production" &&
    process.env.LOCAL_DNS_SERVER
) {
    dns.setServers([process.env.LOCAL_DNS_SERVER]);

    console.log(
        "Custom DNS enabled:",
        process.env.LOCAL_DNS_SERVER
    );
}

// ==========================================
// 2. IMPORT PACKAGES
// ==========================================

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const http = require("node:http");
const mongoose = require("mongoose");

const { Server } = require("socket.io");
const WebSocket = require("ws");
const { rateLimit } = require("express-rate-limit");

// ==========================================
// 3. IMPORT PROJECT FILES
// ==========================================

// Database
const connectDB = require("./config/db");

// Routes
const authRoutes = require("./routes/authRoutes");
const matchRoutes = require("./routes/matchRoutes");
const cricketRoutes = require("./routes/cricketRoutes");
const aiRoutes = require("./routes/aiRoutes");
const predictionRoutes = require("./routes/predictionRoutes");
const chatRoutes = require("./routes/chatRoutes");
const ballRoutes = require("./routes/ballRoutes");

// Controllers and Models
const { syncMatches } = require("./controllers/cricketController");
const Ball = require("./models/Ball");

// Services
const { startBallSimulator } = require("./services/ballSimulator");

// ==========================================
// 4. CREATE EXPRESS APP
// ==========================================

const app = express();

const server = http.createServer(app);

const PORT = process.env.PORT || 5000;

app.disable("x-powered-by");

// ==========================================
// 5. CORS + SECURITY MIDDLEWARE
// ==========================================

const allowedOrigins = [
    "http://localhost:5173",
    "https://crickbuzzcom.netlify.app",
    process.env.FRONTEND_URL
]
    .filter(Boolean)
    .map((origin) => origin.trim().replace(/\/+$/, ""));

const corsOptions = {
    origin: (origin, callback) => {
        // Allow requests without an Origin header
        if (!origin) {
            return callback(null, true);
        }

        const normalizedOrigin = origin.replace(/\/+$/, "");

        if (allowedOrigins.includes(normalizedOrigin)) {
            return callback(null, true);
        }

        console.error("CORS Blocked Origin:", origin);

        return callback(
            new Error("CORS: Origin not allowed")
        );
    },

    methods: [
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS"
    ],

    allowedHeaders: [
        "Content-Type",
        "Authorization"
    ],

    credentials: true,

    optionsSuccessStatus: 204
};

// CORS must run before security middleware and API routes
app.use(cors(corsOptions));

console.log("Allowed Frontend Origins:", allowedOrigins);

// Security headers
app.use(helmet());

// Request body parsing
app.use(express.json({
    limit: "1mb"
}));

app.use(express.urlencoded({
    extended: true
}));

// ==========================================
// 6. SOCKET.IO SERVER
// ==========================================

const io = new Server(server, {
    cors: {
        origin: allowedOrigins,
        methods: ["GET", "POST"],
        credentials: true
    },

    transports: ["websocket", "polling"]
});

app.set("io", io);

// ==========================================
// 7. STANDARD WEBSOCKET SERVER
// ==========================================

const wss = new WebSocket.Server({
    noServer: true,
    maxPayload: 1024
});

// Store connected clients by match ID
const matchClients = new Map();

// ==========================================
// 8. SEND BALL TO WEBSOCKET CLIENT
// ==========================================

const sendBall = (ws, ball) => {
    if (ws.readyState !== WebSocket.OPEN) {
        return;
    }

    const seq = Number(ball.seq);

    if (!Number.isSafeInteger(seq) || seq <= ws.lastSeq) {
        return;
    }

    ws.send(JSON.stringify({
        type: "ball",
        seq,
        ball
    }));

    ws.lastSeq = seq;
};

// ==========================================
// 9. PUBLISH NEW BALL
// ==========================================

const publishBall = (matchId, ball) => {
    if (!matchId || !ball) {
        return;
    }

    if (!Number.isSafeInteger(Number(ball.seq))) {
        return;
    }

    const clients = matchClients.get(String(matchId));

    if (!clients) {
        return;
    }

    clients.forEach((ws) => {
        if (ws.readyState !== WebSocket.OPEN) {
            return;
        }

        if (ws.isReplaying) {
            ws.liveQueue.push(ball);
        } else {
            sendBall(ws, ball);
        }
    });
};

// ==========================================
// 10. WEBSOCKET UPGRADE HANDLER
// ==========================================

server.on("upgrade", (request, socket, head) => {
    let url;

    try {
        url = new URL(
            request.url,
            `http://${request.headers.host}`
        );
    } catch (error) {
        socket.destroy();
        return;
    }

    // Socket.IO manages its own upgrade requests
    if (url.pathname !== "/ws") {
        return;
    }

    const matchId = url.searchParams.get("matchId");

    const sinceValue =
        url.searchParams.get("since") || "0";

    const since = Number(sinceValue);

    // Validate WebSocket request
    if (
        !matchId ||
        matchId.length > 100 ||
        !Number.isSafeInteger(since) ||
        since < 0
    ) {
        socket.write(
            "HTTP/1.1 400 Bad Request\r\n\r\n"
        );

        socket.destroy();
        return;
    }

    wss.handleUpgrade(
        request,
        socket,
        head,
        (ws) => {
            ws.matchId = matchId;
            ws.lastSeq = since;
            ws.isReplaying = true;
            ws.liveQueue = [];

            wss.emit("connection", ws, request);
        }
    );
});

// ==========================================
// 11. WEBSOCKET CONNECTION AND REPLAY
// ==========================================

wss.on("connection", async (ws) => {
    const matchId = ws.matchId;

    console.log(
        `WebSocket connected | Match: ${matchId} | Since: ${ws.lastSeq}`
    );

    // Create match client group
    if (!matchClients.has(matchId)) {
        matchClients.set(matchId, new Set());
    }

    const clients = matchClients.get(matchId);

    clients.add(ws);

    // Handle disconnect
    ws.on("close", () => {
        clients.delete(ws);

        if (clients.size === 0) {
            matchClients.delete(matchId);
        }

        console.log(
            `WebSocket disconnected | Match: ${matchId}`
        );
    });

    // Handle errors
    ws.on("error", (error) => {
        console.error(
            "WebSocket Error:",
            error.message
        );
    });

    try {
        // Fetch missed balls from MongoDB
        const missedBalls = await Ball.find({
            matchId,
            seq: {
                $gt: ws.lastSeq
            }
        })
            .sort({ seq: 1 })
            .lean();

        // Send missed balls
        for (const ball of missedBalls) {
            if (ws.readyState !== WebSocket.OPEN) {
                return;
            }

            sendBall(ws, ball);
        }

        // Send new balls collected during replay
        while (ws.readyState === WebSocket.OPEN) {
            ws.liveQueue.sort(
                (a, b) => Number(a.seq) - Number(b.seq)
            );

            const pendingBalls = ws.liveQueue;

            ws.liveQueue = [];

            for (const ball of pendingBalls) {
                if (ws.readyState !== WebSocket.OPEN) {
                    return;
                }

                sendBall(ws, ball);
            }

            // Replay completed
            if (ws.liveQueue.length === 0) {
                ws.isReplaying = false;
                break;
            }
        }

        console.log(
            `WebSocket replay completed | Match: ${matchId} | Last Seq: ${ws.lastSeq}`
        );

    } catch (error) {
        console.error(
            "WebSocket Replay Error:",
            error.message
        );

        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: "error",
                message: "Unable to replay missed balls"
            }));

            ws.close(1011, "Replay failed");
        }
    }
});

// ==========================================
// 12. SOCKET.IO CONNECTION
// ==========================================

io.on("connection", (socket) => {
    console.log(
        "Socket.IO Connected:",
        socket.id
    );

    // Join match room
    socket.on("joinMatch", (matchId) => {
        if (
            typeof matchId !== "string" ||
            !matchId.trim()
        ) {
            return;
        }

        const room = `match:${matchId.trim()}`;

        socket.join(room);

        console.log(
            `${socket.id} joined ${room}`
        );
    });

    // Leave match room
    socket.on("leaveMatch", (matchId) => {
        if (
            typeof matchId !== "string" ||
            !matchId.trim()
        ) {
            return;
        }

        const room = `match:${matchId.trim()}`;

        socket.leave(room);
    });

    // Disconnect
    socket.on("disconnect", () => {
        console.log(
            "Socket.IO Disconnected:",
            socket.id
        );
    });
});

// ==========================================
// 13. AUTHENTICATION RATE LIMITER
// ==========================================

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,

    limit: 30,

    standardHeaders: true,

    legacyHeaders: false,

    message: {
        success: false,
        message: "Too many requests. Please try again later."
    }
});

// ==========================================
// 14. HEALTH CHECK API
// ==========================================

app.get("/api/health", (req, res) => {
    const dbConnected =
        mongoose.connection.readyState === 1;

    res.status(200).json({
        success: true,

        status: "ok",

        service: "Krikbuzz Live Backend",

        server: "Online",

        database: dbConnected
            ? "Connected"
            : "Disconnected",

        socket: "Ready",

        websocket: "Ready",

        uptime: process.uptime(),

        timestamp: new Date().toISOString()
    });
});

// ==========================================
// 15. API ROUTES
// ==========================================

// Ball Routes
app.use("/api/matches", ballRoutes);

// Fan Chat
app.use("/api/matches", chatRoutes);

// Predictions
app.use("/api/matches", predictionRoutes);

// Authentication
app.use("/api/auth", authLimiter, authRoutes);

// Matches
app.use("/api/matches", matchRoutes);

// Cricket API
app.use("/api/cricket", cricketRoutes);

// AI Assistant
app.use("/api/ai", aiRoutes);

// ==========================================
// 16. 404 HANDLER
// ==========================================

app.use((req, res) => {
    res.status(404).json({
        success: false,

        message: `Route not found: ${req.method} ${req.originalUrl}`
    });
});

// ==========================================
// 17. GLOBAL ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {
    console.error(
        "Server Error:",
        err.message
    );

    if (res.headersSent) {
        return next(err);
    }

    const statusCode =
        err.statusCode || err.status || 500;

    res.status(statusCode).json({
        success: false,

        message:
            statusCode === 500 &&
            process.env.NODE_ENV === "production"
                ? "Internal Server Error"
                : err.message || "Something went wrong"
    });
});

// ==========================================
// 18. CRICKET SCORE REFRESH
// ==========================================

let isRefreshing = false;

let syncInterval = null;

const refreshScores = async () => {
    if (isRefreshing) {
        return;
    }

    isRefreshing = true;

    try {
        console.log(
            "Fetching latest cricket scores..."
        );

        await syncMatches(io);

        console.log(
            "Automatic score refresh completed"
        );

    } catch (error) {
        console.error(
            "Automatic Refresh Error:",
            error.message
        );

    } finally {
        isRefreshing = false;
    }
};

// ==========================================
// 19. BACKGROUND SERVICES
// ==========================================

let simulatorStarted = false;

const startBackgroundServices = async () => {
    console.log("--------------------------------");
    console.log("Starting Background Services...");
    console.log("--------------------------------");

    // Optional external Cricket API refresh
    if (process.env.ENABLE_CRICKET_REFRESH === "true") {
        const refreshInterval =
            Number(process.env.CRICKET_REFRESH_INTERVAL) || 300000;

        console.log(
            "Automatic Cricket API Refresh: Enabled"
        );

        // Initial refresh
        await refreshScores();

        // Automatic refresh
        if (!syncInterval) {
            syncInterval = setInterval(
                refreshScores,
                refreshInterval
            );
        }

        console.log(
            `Refresh Interval: ${refreshInterval / 1000} seconds`
        );

    } else {
        console.log(
            "Automatic Cricket API Refresh: Disabled"
        );
    }

    // Demo Simulator
    if (!simulatorStarted) {
        try {
            startBallSimulator(io);

            simulatorStarted = true;

            console.log(
                "Demo Ball Simulator Started"
            );

        } catch (error) {
            console.error(
                "Demo Simulator Error:",
                error.message
            );
        }
    }

    console.log("--------------------------------");
    console.log("Background Services Ready");
    console.log("--------------------------------");
};

// ==========================================
// 20. SERVER STARTUP
// ==========================================

const startServer = () => {
    // Validate required environment variables
    if (!process.env.MONGO_URI) {
        console.error(
            "MONGO_URI is missing in environment variables"
        );
    }

    if (!process.env.JWT_SECRET) {
        console.warn(
            "WARNING: JWT_SECRET is missing"
        );
    }

    // Start HTTP server BEFORE MongoDB connection
    server.listen(PORT, "0.0.0.0", () => {
        console.log("--------------------------------");
        console.log("Krikbuzz Live Backend Started");
        console.log("Port:", PORT);
        console.log("HTTP Server: Ready");
        console.log("MongoDB: Connecting...");
        console.log("Socket.IO: Ready");
        console.log("Standard WebSocket: /ws");
        console.log("AI Assistant: Ready");
        console.log("--------------------------------");
    });

    // Handle server errors
    server.on("error", (error) => {
        console.error(
            "HTTP Server Error:",
            error.message
        );
    });

    // MongoDB connection in background
    connectDB()
        .then(async () => {
            console.log("--------------------------------");
            console.log("MongoDB Connected");
            console.log("--------------------------------");

            await startBackgroundServices();

        })
        .catch((error) => {
            console.error(
                "MongoDB Connection Error:",
                error.message
            );
        });
};

// ==========================================
// 21. GRACEFUL SHUTDOWN
// ==========================================

let isShuttingDown = false;

const shutdown = (signal) => {
    if (isShuttingDown) {
        return;
    }

    isShuttingDown = true;

    console.log(
        `${signal} received. Shutting down server...`
    );

    // Stop score refresh
    if (syncInterval) {
        clearInterval(syncInterval);
        syncInterval = null;
    }

    // Close WebSocket clients
    wss.clients.forEach((client) => {
        client.close(1001, "Server shutting down");
    });

    // Close Socket.IO and HTTP server
    io.close(async () => {
        try {
            await mongoose.disconnect();

            console.log("MongoDB Disconnected");

            console.log(
                "Krikbuzz Server Shutdown Complete"
            );

            process.exit(0);

        } catch (error) {
            console.error(
                "Shutdown Error:",
                error.message
            );

            process.exit(1);
        }
    });

    // Force shutdown if graceful shutdown hangs
    setTimeout(() => {
        console.error("Forced Server Shutdown");
        process.exit(1);
    }, 10000).unref();
};

// ==========================================
// 22. PROCESS SIGNALS
// ==========================================

process.on("SIGTERM", () => {
    shutdown("SIGTERM");
});

process.on("SIGINT", () => {
    shutdown("SIGINT");
});

// ==========================================
// 23. START APPLICATION
// ==========================================

startServer();

// ==========================================
// 24. EXPORT
// ==========================================

module.exports = {
    app,
    server,
    io,
    wss,
    publishBall
};
