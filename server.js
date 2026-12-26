
// 1. DNS Configuration
const dns = require("node:dns");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

// 2. Environment Variables
const dotenv = require("dotenv");
dotenv.config();

// 3. Import Packages
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const http = require("node:http");
const { Server } = require("socket.io");
const WebSocket = require("ws");
const { rateLimit } = require("express-rate-limit");

// 4. Import Routes, Database and Services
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

// 5. Create Express App
const app = express();

// 6. Security Middleware
app.disable("x-powered-by");
app.use(helmet());

const frontendURL =
    process.env.FRONTEND_URL || "http://localhost:5173";

app.use(cors({
    origin: frontendURL
}));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

// 7. Create HTTP Server
const server = http.createServer(app);

// 8. Create Socket.IO Server
const io = new Server(server, {
    cors: {
        origin: frontendURL,
        methods: ["GET", "POST"]
    }
});

app.set("io", io);

// 9. Create Standard WebSocket Server
const wss = new WebSocket.Server({
    noServer: true,
    maxPayload: 1024
});

// Store connected WebSocket clients by match
const matchClients = new Map();

// Send one ball to a WebSocket client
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

// Publish a new ball to standard WebSocket clients
const publishBall = (matchId, ball) => {
    if (!matchId || !ball || !Number.isSafeInteger(Number(ball.seq))) {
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

// 10. WebSocket Upgrade Handler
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

    // Let Socket.IO handle its own upgrade requests
    if (url.pathname !== "/ws") {
        return;
    }

    const matchId = url.searchParams.get("matchId");
    const sinceValue = url.searchParams.get("since") || "0";
    const since = Number(sinceValue);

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

    wss.handleUpgrade(request, socket, head, (ws) => {
        ws.matchId = matchId;
        ws.lastSeq = since;
        ws.isReplaying = true;
        ws.liveQueue = [];

        wss.emit("connection", ws, request);
    });
});

// 11. WebSocket Connection and Replay
wss.on("connection", async (ws) => {
    const matchId = ws.matchId;

    console.log(
        `WebSocket connected | Match: ${matchId} | Since: ${ws.lastSeq}`
    );

    if (!matchClients.has(matchId)) {
        matchClients.set(matchId, new Set());
    }

    const clients = matchClients.get(matchId);

    // Subscribe before reading history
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
        // Read all missed balls in sequence order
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

        // Drain live queue, including balls arriving while draining
        while (ws.readyState === WebSocket.OPEN) {
            ws.liveQueue.sort((a, b) => a.seq - b.seq);

            const pendingBalls = ws.liveQueue;
            ws.liveQueue = [];

            for (const ball of pendingBalls) {
                if (ws.readyState !== WebSocket.OPEN) return;

                sendBall(ws, ball);
            }

            if (ws.liveQueue.length === 0) {
                // No await occurs between this check and setting false.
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

// 12. Socket.IO Connection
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

// 13. Authentication Rate Limiter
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

// 14. Health Check
app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

// 15. API Routes
app.use("/api/matches", ballRoutes);
app.use("/api/matches", chatRoutes);
app.use("/api/matches", predictionRoutes);
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/cricket", cricketRoutes);
app.use("/api/ai", aiRoutes);

// 16. 404 Handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
});

// 17. Global Error Handler
app.use((err, req, res, next) => {
    console.error("Error:", err);

    const statusCode = err.statusCode || err.status || 500;

    res.status(statusCode).json({
        success: false,
        message:
            statusCode === 500 && process.env.NODE_ENV === "production"
                ? "Internal Server Error"
                : err.message || "Something went wrong"
    });
});

// 18. Automatic Score Refresh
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

// 19. Start Server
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
            console.log(`Server: http://localhost:${PORT}`);
            console.log(`Health: http://localhost:${PORT}/api/health`);
            console.log("MongoDB: Connected");
            console.log("Socket.IO: Ready");
            console.log("Standard WebSocket: /ws");
            console.log("AI Assistant: Ready");
            console.log("Automatic Score Refresh: Enabled");
            console.log("Refresh Interval: 60 Seconds");
            console.log("--------------------------------");

            refreshScores();

            setInterval(refreshScores, 60000);

            startBallSimulator(io);
        });

    } catch (error) {
        console.error("Server Error:", error.message);
        process.exit(1);
    }
};

// 20. Run Application
startServer();

// Export for simulator integration and testing
module.exports = {
    app,
    server,
    io,
    wss,
    publishBall
};
