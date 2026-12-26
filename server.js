const dns = require("node:dns");

// Use Windows DNS resolver
dns.setServers(["10.86.169.121"]);

require("dotenv").config();
// 1. Environment Variables
require("dotenv").config();

// 2. Import Packages
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const http = require("node:http");
const { Server } = require("socket.io");
const WebSocket = require("ws");
const { rateLimit } = require("express-rate-limit");

// 3. Import Routes, Database and Services
const connectDB = require("./config/db");

const authRoutes = require("./routes/authRoutes");
const matchRoutes = require("./routes/matchRoutes");
const cricketRoutes = require("./routes/cricketRoutes");
const aiRoutes = require("./routes/aiRoutes");
const predictionRoutes = require("./routes/predictionRoutes");
const chatRoutes = require("./routes/chatRoutes");
const ballRoutes = require("./routes/ballRoutes");

const { syncMatches } = require("./controllers/cricketController");
const Ball = require("./models/Ball");
const { startBallSimulator } = require("./services/ballSimulator");

// 4. Create Express App
const app = express();

app.disable("x-powered-by");
app.use(helmet());

const frontendURL =
    process.env.FRONTEND_URL || "http://localhost:5173";

app.use(cors({
    origin: frontendURL
}));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

// 5. Create HTTP Server
const server = http.createServer(app);

// 6. Create Socket.IO Server
const io = new Server(server, {
    cors: {
        origin: frontendURL,
        methods: ["GET", "POST"]
    }
});

app.set("io", io);

// 7. Standard WebSocket Server
const wss = new WebSocket.Server({
    noServer: true,
    maxPayload: 1024
});

const matchClients = new Map();

// Send one ball to WebSocket client
const sendBall = (ws, ball) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ball.seq <= ws.lastSeq) return;

    ws.send(JSON.stringify({
        type: "ball",
        seq: ball.seq,
        ball
    }));

    ws.lastSeq = ball.seq;
};

// Publish new ball
const publishBall = (matchId, ball) => {
    if (!matchId || !ball ||
        !Number.isSafeInteger(Number(ball.seq))) {
        return;
    }

    const clients = matchClients.get(String(matchId));

    if (!clients) return;

    clients.forEach((ws) => {
        if (ws.readyState !== WebSocket.OPEN) return;

        if (ws.isReplaying) {
            ws.liveQueue.push(ball);
        } else {
            sendBall(ws, ball);
        }
    });
};

// 8. WebSocket Upgrade Handler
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

    // Socket.IO handles its own upgrade requests
    if (url.pathname !== "/ws") return;

    const matchId = url.searchParams.get("matchId");
    const sinceValue = url.searchParams.get("since") || "0";
    const since = Number(sinceValue);

    if (
        !matchId ||
        matchId.length > 100 ||
        !Number.isSafeInteger(since) ||
        since < 0
    ) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
        ws.matchId = matchId;
        ws.lastSeq = since;
        ws.isReplaying = true;
        ws.liveQueue = [];

        wss.emit("connection", ws, request);
    });
});

// 9. WebSocket Connection and Replay
wss.on("connection", async (ws) => {
    const matchId = ws.matchId;

    console.log(
        `WebSocket connected | Match: ${matchId} | Since: ${ws.lastSeq}`
    );

    if (!matchClients.has(matchId)) {
        matchClients.set(matchId, new Set());
    }

    const clients = matchClients.get(matchId);
    clients.add(ws);

    ws.on("close", () => {
        clients.delete(ws);

        if (clients.size === 0) {
            matchClients.delete(matchId);
        }

        console.log(`WebSocket disconnected | Match: ${matchId}`);
    });

    ws.on("error", (error) => {
        console.error("WebSocket error:", error.message);
    });

    try {
        const missedBalls = await Ball.find({
            matchId,
            seq: { $gt: ws.lastSeq }
        })
            .sort({ seq: 1 })
            .lean();

        for (const ball of missedBalls) {
            if (ws.readyState !== WebSocket.OPEN) return;
            sendBall(ws, ball);
        }

        while (ws.readyState === WebSocket.OPEN) {
            ws.liveQueue.sort((a, b) => a.seq - b.seq);

            const pendingBalls = ws.liveQueue;
            ws.liveQueue = [];

            for (const ball of pendingBalls) {
                if (ws.readyState !== WebSocket.OPEN) return;
                sendBall(ws, ball);
            }

            if (ws.liveQueue.length === 0) {
                ws.isReplaying = false;
                break;
            }
        }

        console.log(
            `WebSocket replay completed | Match: ${matchId} | Last Seq: ${ws.lastSeq}`
        );

    } catch (error) {
        console.error("WebSocket replay error:", error);

        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: "error",
                message: "Unable to replay missed balls"
            }));

            ws.close(1011, "Replay failed");
        }
    }
});

// 10. Socket.IO Connection
io.on("connection", (socket) => {
    console.log("Socket.IO connected:", socket.id);

    socket.on("joinMatch", (matchId) => {
        if (typeof matchId !== "string" || !matchId.trim()) {
            return;
        }

        const room = `match:${matchId.trim()}`;
        socket.join(room);

        console.log(`${socket.id} joined ${room}`);
    });

    socket.on("leaveMatch", (matchId) => {
        if (typeof matchId !== "string" || !matchId.trim()) {
            return;
        }

        socket.leave(`match:${matchId.trim()}`);
    });

    socket.on("disconnect", () => {
        console.log("Socket.IO disconnected:", socket.id);
    });
});

// 11. Authentication Rate Limiter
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

// 12. Health Check
app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        service: "Krikbuzz Live Backend"
    });
});

// 13. API Routes
app.use("/api/matches", ballRoutes);
app.use("/api/matches", chatRoutes);
app.use("/api/matches", predictionRoutes);
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/cricket", cricketRoutes);
app.use("/api/ai", aiRoutes);

// 14. 404 Handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
});

// 15. Global Error Handler
app.use((err, req, res, next) => {
    console.error("Error:", err);

    const statusCode = err.statusCode || err.status || 500;

    res.status(statusCode).json({
        success: false,
        message:
            statusCode === 500 &&
            process.env.NODE_ENV === "production"
                ? "Internal Server Error"
                : err.message || "Something went wrong"
    });
});

// 16. Automatic Cricket Score Refresh
let isRefreshing = false;

const refreshScores = async () => {
    if (isRefreshing) return;

    isRefreshing = true;

    try {
        console.log("Fetching latest cricket scores...");
        await syncMatches(io);
        console.log("Automatic score refresh completed");
    } catch (error) {
        console.error("Automatic refresh error:", error.message);
    } finally {
        isRefreshing = false;
    }
};

// 17. Start Server
const startServer = async () => {
    try {
        if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
            throw new Error("MONGO_URI and JWT_SECRET are required");
        }

        await connectDB();

        const PORT = process.env.PORT || 5000;

        server.listen(PORT, () => {
            console.log("--------------------------------");
            console.log("Krikbuzz Live Backend Started");
            console.log(`Port: ${PORT}`);
            console.log("MongoDB: Connected");
            console.log("Socket.IO: Ready");
            console.log("Standard WebSocket: /ws");
            console.log("AI Assistant: Ready");
            console.log("--------------------------------");

            // External Cricket API refresh is OFF by default.
            // Enable it from Render environment variables when quota is available.
            if (process.env.ENABLE_CRICKET_REFRESH === "true") {
                console.log("Automatic Score Refresh: Enabled");

                refreshScores();

                const refreshInterval =
                    Number(process.env.CRICKET_REFRESH_INTERVAL) || 300000;

                setInterval(refreshScores, refreshInterval);

                console.log(
                    `Refresh Interval: ${refreshInterval / 1000} seconds`
                );
            } else {
                console.log("Automatic Cricket API Refresh: Disabled");
            }

            // Demo simulator remains enabled
            startBallSimulator(io);
            console.log("Demo Ball Simulator: Started");
        });

    } catch (error) {
        console.error("Server Error:", error.message);
        process.exit(1);
    }
};

// 18. Run Application
startServer();

// Export
module.exports = {
    app,
    server,
    io,
    wss,
    publishBall
};
