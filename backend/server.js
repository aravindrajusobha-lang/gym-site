const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomBytes, scrypt: scryptCallback, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { MongoClient } = require("mongodb");

const scrypt = promisify(scryptCallback);

const PORT = Number(process.env.PORT) || 5000;
const FRONTEND_DIR = path.resolve(__dirname, "..", "frontend");
const CONTACT_MESSAGES_FILE = path.join(__dirname, "data", "contact-messages.jsonl");
const MAX_BODY_BYTES = 10 * 1024;
const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME = "gym_session";
const OWNER_COOKIE_NAME = "gym_owner";
const OWNER_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
const FRONTEND_ORIGINS = new Set(
    (process.env.FRONTEND_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
);
const ownerSessions = new Map();
const ownerEventClients = new Map();
const PAGE_ROUTES = {
    "/about": "/programs.html",
    "/contact": "/contact.html",
    "/explore-gym": "/programs.html",
    "/facilities": "/facilities.html",
    "/membership": "/membership.html",
    "/programs": "/programs.html",
    "/register": "/register.html",
    "/member": "/register.html",
};
const SECTION_ROUTES = new Set(["/home"]);
let database;
let mongoClient;
const PROGRAMS = [
    {
        icon: "🏋️",
        name: "Weight Training",
        description: "Build strength and muscle with professional training and modern gym equipment.",
    },
    {
        icon: "💪",
        name: "Personal Training",
        description: "Get personalized guidance to achieve your fitness goals faster and effectively.",
    },
    {
        icon: "🔥",
        name: "Fat Loss",
        description: "Improve your fitness and burn calories with structured workout programs.",
    },
    {
        icon: "⚡",
        name: "Strength Training",
        description: "Increase your power, endurance and overall physical performance.",
    },
];
const MEMBERSHIP_PLANS = [
    {
        id: "basic",
        name: "BASIC",
        priceInRupees: 999,
        features: ["Gym Access", "Basic Equipment", "General Guidance", "Fitness Environment"],
        buttonLabel: "GET STARTED",
    },
    {
        id: "premium",
        name: "PREMIUM",
        priceInRupees: 1499,
        features: ["Full Gym Access", "Personal Guidance", "Workout Plan", "Priority Support"],
        buttonLabel: "JOIN PREMIUM",
        featured: true,
    },
    {
        id: "pro",
        name: "PRO",
        priceInRupees: 1999,
        features: ["Premium Gym Access", "Personal Trainer", "Customized Workout", "Fitness Consultation"],
        buttonLabel: "GO PRO",
    },
];
const MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
};

function sendJson(response, statusCode, payload) {
    response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(payload));
}

function getCookies(request) {
    return Object.fromEntries(
        (request.headers.cookie || "")
            .split(";")
            .map((part) => part.trim().split("="))
            .filter(([name, value]) => name && value),
    );
}

function setSessionCookie(response, token, maxAge) {
    const cookiePolicy = process.env.NODE_ENV === "production" ? "; Secure; SameSite=None" : "; SameSite=Lax";
    response.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE_NAME}=${token}; HttpOnly${cookiePolicy}; Path=/; Max-Age=${maxAge}`,
    );
}

function getSafeUser(user) {
    return {
        id: user._id.toString(),
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        createdAt: user.createdAt,
        membership: user.membership ? {
            planId: user.membership.planId,
            planName: user.membership.planName,
            amountInRupees: user.membership.amountInRupees,
            paymentMethod: user.membership.paymentMethod,
            paymentStatus: user.membership.paymentStatus,
            status: user.membership.status,
            paidAt: user.membership.paidAt,
        } : null,
    };
}

function createDemoMembership(planId, paymentMethod) {
    const plan = MEMBERSHIP_PLANS.find((candidate) => candidate.id === planId);
    const allowedMethods = new Set(["upi_demo", "card_demo", "cash_at_gym"]);
    if (!plan || !allowedMethods.has(paymentMethod)) return null;
    const paymentPending = paymentMethod === "cash_at_gym";
    return {
        planId: plan.id,
        planName: plan.name,
        amountInRupees: plan.priceInRupees,
        paymentMethod,
        paymentStatus: paymentPending ? "pending" : "demo_paid",
        status: paymentPending ? "pending_payment" : "active",
        paidAt: paymentPending ? null : new Date(),
        updatedAt: new Date(),
    };
}

function broadcastOwnerEvent(eventName, payload) {
    const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const [response, token] of ownerEventClients) {
        if (!ownerSessions.has(token) || ownerSessions.get(token) <= Date.now() || response.destroyed) {
            ownerEventClients.delete(response);
            if (!response.destroyed) response.end();
            continue;
        }
        response.write(message);
    }
}

async function connectDatabase() {
    if (!process.env.MONGODB_URI) {
        console.warn("MongoDB is not configured. Set MONGODB_URI to enable member registration and login.");
        return;
    }

    mongoClient = new MongoClient(process.env.MONGODB_URI);
    await mongoClient.connect();
    database = mongoClient.db(process.env.MONGODB_DB || "bodycare_gym");
    await Promise.all([
        database.collection("members").createIndex({ email: 1 }, { unique: true }),
        database.collection("sessions").createIndex({ tokenHash: 1 }, { unique: true }),
        database.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
    console.log(`Connected to MongoDB database "${database.databaseName}".`);
}

async function readJsonObject(request, response) {
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        sendJson(response, 400, { error: "Request body must be a JSON object." });
        return null;
    }
    return body;
}

async function startSession(userId, response) {
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    await database.collection("sessions").insertOne({
        tokenHash: createHash("sha256").update(token).digest("hex"),
        userId,
        expiresAt,
    });
    setSessionCookie(response, token, SESSION_LIFETIME_MS / 1000);
}

async function sendMemberRegistrationConfirmation(member) {
    if (member.membership?.paymentStatus !== "demo_paid") {
        return {
            email: { status: "skipped", reason: "Payment is pending." },
            sms: { status: "skipped", reason: "Payment is pending." },
        };
    }

    const planName = member.membership.planName;
    const amount = member.membership.amountInRupees;
    const confirmationText = `Hi ${member.fullName}, your ${planName} membership at Body Care Gym is confirmed. Amount: Rs. ${amount}. This was a demo payment; no money was charged.`;
    const outcomes = {};

    const resendConfigured = process.env.RESEND_API_KEY && process.env.RESEND_FROM;
    if (!resendConfigured) {
        outcomes.email = { status: "not_configured" };
    } else {
        try {
            const emailResponse = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    from: process.env.RESEND_FROM,
                    to: [member.email],
                    subject: "Your Body Care Gym membership is confirmed",
                    text: `${confirmationText}\n\nSign in to your member portal to view your membership details.`,
                }),
                signal: AbortSignal.timeout(10000),
            });
            if (!emailResponse.ok) throw new Error(`Resend returned HTTP ${emailResponse.status}`);
            outcomes.email = { status: "accepted" };
        } catch (error) {
            console.error("Member confirmation email failed:", error.message);
            outcomes.email = { status: "failed" };
        }
    }

    const twilioConfigured = process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER;
    if (!twilioConfigured) {
        outcomes.sms = { status: "not_configured" };
    } else if (!/^\+[1-9]\d{7,14}$/.test(member.phone.replace(/[\s().-]/g, ""))) {
        outcomes.sms = { status: "invalid_phone" };
    } else {
        try {
            const form = new URLSearchParams({
                To: member.phone.replace(/[\s().-]/g, ""),
                From: process.env.TWILIO_PHONE_NUMBER,
                Body: confirmationText,
            });
            const credentials = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
            const smsResponse = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(process.env.TWILIO_ACCOUNT_SID)}/Messages.json`, {
                method: "POST",
                headers: {
                    Authorization: `Basic ${credentials}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: form,
                signal: AbortSignal.timeout(10000),
            });
            if (!smsResponse.ok) throw new Error(`Twilio returned HTTP ${smsResponse.status}`);
            outcomes.sms = { status: "accepted" };
        } catch (error) {
            console.error("Member confirmation SMS failed:", error.message);
            outcomes.sms = { status: "failed" };
        }
    }
    return outcomes;
}

async function getSessionMember(request) {
    const token = getCookies(request)[SESSION_COOKIE_NAME];
    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
        return null;
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const session = await database.collection("sessions").findOne({
        tokenHash,
        expiresAt: { $gt: new Date() },
    });
    if (!session) {
        return null;
    }

    return database.collection("members").findOne({ _id: session.userId });
}

async function handleRegistration(request, response) {
    const body = await readJsonObject(request, response);
    if (!body) {
        return;
    }

    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const membership = createDemoMembership(body.planId, body.paymentMethod);

    if (!membership) {
        sendJson(response, 400, { error: "Choose a membership plan and demo payment method to register." });
        return;
    }

    if (
        fullName.length < 2 ||
        fullName.length > 100 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 ||
        phone.length < 7 ||
        phone.length > 30 ||
        password.length < 10 ||
        password.length > 128
    ) {
        sendJson(response, 400, {
            error: "Enter a valid name, email, phone number, and password (10–128 characters).",
        });
        return;
    }

    const salt = randomBytes(16);
    const passwordHash = await scrypt(password, salt, 64);
    let result;
    try {
        result = await database.collection("members").insertOne({
            fullName,
            email,
            phone,
            passwordSalt: salt.toString("hex"),
            passwordHash: passwordHash.toString("hex"),
            createdAt: new Date(),
            membership,
        });
    } catch (error) {
        if (error.code === 11000) {
            sendJson(response, 409, { error: "An account with this email already exists." });
            return;
        }
        throw error;
    }

    const member = await database.collection("members").findOne({ _id: result.insertedId });
    await startSession(result.insertedId, response);
    const safeMember = getSafeUser(member);
    broadcastOwnerEvent("member-joined", { member: safeMember });
    const confirmation = await sendMemberRegistrationConfirmation(member);
    sendJson(response, 201, { member: safeMember, confirmation });
}

async function handleLogin(request, response) {
    const body = await readJsonObject(request, response);
    if (!body) {
        return;
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const member = await database.collection("members").findOne({ email });

    if (!member || password.length > 128) {
        sendJson(response, 401, { error: "Email or password is incorrect." });
        return;
    }

    const suppliedHash = await scrypt(password, Buffer.from(member.passwordSalt, "hex"), 64);
    const storedHash = Buffer.from(member.passwordHash, "hex");
    if (suppliedHash.length !== storedHash.length || !timingSafeEqual(suppliedHash, storedHash)) {
        sendJson(response, 401, { error: "Email or password is incorrect." });
        return;
    }

    await startSession(member._id, response);
    sendJson(response, 200, { member: getSafeUser(member) });
}

async function handleMembershipSelection(request, response) {
    const body = await readJsonObject(request, response);
    if (!body) return;
    const currentMember = await getSessionMember(request);
    if (!currentMember) {
        sendJson(response, 401, { error: "Please sign in to update your membership." });
        return;
    }
    const membership = createDemoMembership(body.planId, body.paymentMethod);
    if (!membership) {
        sendJson(response, 400, { error: "Choose a valid plan and demo payment method." });
        return;
    }
    await database.collection("members").updateOne({ _id: currentMember._id }, { $set: { membership } });
    const member = await database.collection("members").findOne({ _id: currentMember._id });
    const safeMember = getSafeUser(member);
    sendJson(response, 200, { member: safeMember });
    broadcastOwnerEvent("membership-updated", { member: safeMember });
}

async function handleAuthRoute(request, response, pathname) {
    if (pathname === "/api/auth/logout" && request.method === "POST") {
        const token = getCookies(request)[SESSION_COOKIE_NAME];
        if (database && token && /^[a-f0-9]{64}$/.test(token)) {
            await database.collection("sessions").deleteOne({
                tokenHash: createHash("sha256").update(token).digest("hex"),
            });
        }
        setSessionCookie(response, "", 0);
        sendJson(response, 200, { message: "You have been signed out." });
        return;
    }

    if (!database) {
        sendJson(response, 503, { error: "Member accounts are unavailable until MongoDB Atlas is configured." });
        return;
    }

    if (pathname === "/api/auth/register" && request.method === "POST") {
        await handleRegistration(request, response);
        return;
    }

    if (pathname === "/api/auth/login" && request.method === "POST") {
        await handleLogin(request, response);
        return;
    }

    if (pathname === "/api/auth/membership" && request.method === "POST") {
        await handleMembershipSelection(request, response);
        return;
    }

    if (pathname === "/api/auth/me" && request.method === "GET") {
        const member = await getSessionMember(request);
        if (!member) {
            sendJson(response, 401, { error: "Please sign in to view your dashboard." });
            return;
        }
        sendJson(response, 200, { member: getSafeUser(member) });
        return;
    }

    sendJson(response, 405, { error: "Method not allowed." });
}

async function readJsonBody(request) {
    let body = "";

    for await (const chunk of request) {
        body += chunk;
        if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
            const error = new Error("Request body is too large.");
            error.statusCode = 413;
            throw error;
        }
    }

    try {
        return JSON.parse(body);
    } catch {
        const error = new Error("Request body must be valid JSON.");
        error.statusCode = 400;
        throw error;
    }
}

async function handleContact(request, response) {
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        sendJson(response, 400, { error: "Request body must be a JSON object." });
        return;
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (!name || !phone || !email || !message) {
        sendJson(response, 400, { error: "Name, phone, email, and message are required." });
        return;
    }

    if (
        name.length > 100 ||
        phone.length > 30 ||
        email.length > 254 ||
        message.length > 2000 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
        sendJson(response, 400, { error: "Please provide valid contact details and a shorter message." });
        return;
    }

    const submission = {
        name,
        phone,
        email,
        message,
        submittedAt: new Date().toISOString(),
    };

    await fs.mkdir(path.dirname(CONTACT_MESSAGES_FILE), { recursive: true });
    await fs.appendFile(CONTACT_MESSAGES_FILE, `${JSON.stringify(submission)}\n`, "utf8");
    sendJson(response, 201, { message: "Thanks! Your message has been saved for the gym team to review." });
}

function isOwnerRequest(request) {
    const token = getCookies(request)[OWNER_COOKIE_NAME];
    const expiresAt = token && ownerSessions.get(token);
    if (!expiresAt || expiresAt <= Date.now()) {
        if (token) ownerSessions.delete(token);
        return false;
    }
    return true;
}

async function handleOwnerRoute(request, response, pathname) {
    if (pathname === "/api/owner/login" && request.method === "POST") {
        if (!process.env.OWNER_PASSWORD) {
            sendJson(response, 503, { error: "Set OWNER_PASSWORD in the backend .env file to enable owner access." });
            return;
        }
        const body = await readJsonObject(request, response);
        if (!body) return;
        const supplied = Buffer.from(typeof body.password === "string" ? body.password : "");
        const expected = Buffer.from(process.env.OWNER_PASSWORD);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
            sendJson(response, 401, { error: "Owner password is incorrect." });
            return;
        }
        const token = randomBytes(32).toString("hex");
        ownerSessions.set(token, Date.now() + OWNER_SESSION_LIFETIME_MS);
        const cookiePolicy = process.env.NODE_ENV === "production" ? "; Secure; SameSite=None" : "; SameSite=Lax";
        response.setHeader("Set-Cookie", `${OWNER_COOKIE_NAME}=${token}; HttpOnly${cookiePolicy}; Path=/; Max-Age=${OWNER_SESSION_LIFETIME_MS / 1000}`);
        sendJson(response, 200, { message: "Owner signed in." });
        return;
    }

    if (pathname === "/api/owner/events" && request.method === "GET") {
        const token = getCookies(request)[OWNER_COOKIE_NAME];
        if (!isOwnerRequest(request)) {
            sendJson(response, 401, { error: "Please sign in as the gym owner." });
            return;
        }
        response.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
        });
        response.write("retry: 4000\n\n");
        ownerEventClients.set(response, token);
        const heartbeat = setInterval(() => {
            if (response.destroyed || !ownerSessions.has(token) || ownerSessions.get(token) <= Date.now()) {
                clearInterval(heartbeat);
                ownerEventClients.delete(response);
                if (!response.destroyed) response.end();
                return;
            }
            response.write(": keep-alive\n\n");
        }, 20000);
        heartbeat.unref();
        response.on("close", () => {
            clearInterval(heartbeat);
            ownerEventClients.delete(response);
        });
        return;
    }

    if (pathname === "/api/owner/logout" && request.method === "POST") {
        const token = getCookies(request)[OWNER_COOKIE_NAME];
        if (token) ownerSessions.delete(token);
        for (const [stream, sessionToken] of ownerEventClients) {
            if (sessionToken === token) {
                ownerEventClients.delete(stream);
                if (!stream.destroyed) stream.end();
            }
        }
        const cookiePolicy = process.env.NODE_ENV === "production" ? "; Secure; SameSite=None" : "; SameSite=Lax";
        response.setHeader("Set-Cookie", `${OWNER_COOKIE_NAME}=; HttpOnly${cookiePolicy}; Path=/; Max-Age=0`);
        sendJson(response, 200, { message: "Owner signed out." });
        return;
    }

    if (pathname === "/api/owner/stats" && request.method === "GET") {
        if (!isOwnerRequest(request)) {
            sendJson(response, 401, { error: "Please sign in as the gym owner." });
            return;
        }
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const contactText = await fs.readFile(CONTACT_MESSAGES_FILE, "utf8").catch((error) => {
            if (error.code === "ENOENT") return "";
            throw error;
        });
        const contacts = contactText.split(/\r?\n/).filter(Boolean).map((line) => {
            try { return JSON.parse(line); } catch { return null; }
        }).filter(Boolean);
        const contactCountThisMonth = contacts.filter((entry) => new Date(entry.submittedAt) >= monthStart).length;
        const membersCollection = database?.collection("members");
        const [memberCount, memberCountThisMonth, latestMembers, demoPaymentSummary] = membersCollection
            ? await Promise.all([
                membersCollection.countDocuments(),
                membersCollection.countDocuments({ createdAt: { $gte: monthStart } }),
                membersCollection.find({}, { projection: { fullName: 1, email: 1, createdAt: 1, membership: 1 } }).sort({ "membership.updatedAt": -1, createdAt: -1 }).limit(5).toArray(),
                membersCollection.aggregate([
                    { $match: { "membership.paymentStatus": "demo_paid" } },
                    { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: "$membership.amountInRupees" } } },
                ]).toArray(),
            ])
            : [0, 0, [], []];
        const paymentSummary = demoPaymentSummary[0] || { count: 0, revenue: 0 };
        sendJson(response, 200, {
            members: memberCount,
            newMembersThisMonth: memberCountThisMonth,
            demoPayments: paymentSummary.count,
            demoRevenueInRupees: paymentSummary.revenue,
            inquiries: contacts.length,
            newInquiriesThisMonth: contactCountThisMonth,
            latestInquiries: contacts.slice(-5).reverse().map((entry) => ({
                name: entry.name,
                phone: entry.phone,
                email: entry.email,
                message: entry.message,
                submittedAt: entry.submittedAt,
            })),
            latestMembers: latestMembers.map((member) => ({
                fullName: member.fullName,
                email: member.email,
                createdAt: member.createdAt,
                membership: member.membership ? {
                    planName: member.membership.planName,
                    amountInRupees: member.membership.amountInRupees,
                    paymentMethod: member.membership.paymentMethod,
                    paymentStatus: member.membership.paymentStatus,
                    status: member.membership.status,
                } : null,
            })),
            updatedAt: now.toISOString(),
            databaseConnected: Boolean(database),
        });
        return;
    }

    sendJson(response, 404, { error: "Owner API route not found." });
}

async function serveFrontend(request, response, pathname) {
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(pathname);
    } catch {
        sendJson(response, 400, { error: "Invalid URL path." });
        return;
    }

    const relativePath = decodedPath === "/" ? "index.html" : decodedPath.slice(1);
    const filePath = path.resolve(FRONTEND_DIR, relativePath);
    if (!filePath.startsWith(`${FRONTEND_DIR}${path.sep}`)) {
        sendJson(response, 403, { error: "Forbidden." });
        return;
    }

    try {
        const file = await fs.readFile(filePath);
        const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        response.writeHead(200, { "Content-Type": contentType });
        response.end(request.method === "HEAD" ? undefined : file);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "EISDIR") {
            sendJson(response, 404, { error: "Not found." });
            return;
        }
        throw error;
    }
}

const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

    try {
        const origin = request.headers.origin;
        if (origin) {
            if (!FRONTEND_ORIGINS.has(origin)) {
                sendJson(response, 403, { error: "This website is not allowed to access the gym API." });
                return;
            }
            response.setHeader("Access-Control-Allow-Origin", origin);
            response.setHeader("Access-Control-Allow-Credentials", "true");
            response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            response.setHeader("Access-Control-Allow-Headers", "Content-Type");
            response.setHeader("Vary", "Origin");
            if (request.method === "OPTIONS") {
                response.writeHead(204);
                response.end();
                return;
            }
        }

        if (request.method === "GET" && url.pathname === "/api/programs") {
            sendJson(response, 200, { programs: PROGRAMS });
            return;
        }

        if (request.method === "GET" && url.pathname === "/api/membership-plans") {
            sendJson(response, 200, { plans: MEMBERSHIP_PLANS });
            return;
        }

        if (url.pathname.startsWith("/api/auth/")) {
            await handleAuthRoute(request, response, url.pathname);
            return;
        }

        if (url.pathname.startsWith("/api/owner/")) {
            await handleOwnerRoute(request, response, url.pathname);
            return;
        }

        if (url.pathname === "/api/contact" && request.method === "POST") {
            await handleContact(request, response);
            return;
        }

        if (url.pathname.startsWith("/api/")) {
            sendJson(response, 404, { error: "API route not found." });
            return;
        }

        if (request.method !== "GET" && request.method !== "HEAD") {
            sendJson(response, 405, { error: "Method not allowed." });
            return;
        }

        if (PAGE_ROUTES[url.pathname]) {
            await serveFrontend(request, response, PAGE_ROUTES[url.pathname]);
            return;
        }

        if (SECTION_ROUTES.has(url.pathname)) {
            const section = url.pathname === "/programs" ? "services" : url.pathname.slice(1);
            response.writeHead(302, { Location: `/#${section}` });
            response.end();
            return;
        }

        await serveFrontend(request, response, url.pathname);
    } catch (error) {
        if (error.statusCode) {
            sendJson(response, error.statusCode, { error: error.message });
            return;
        }
        console.error("Request failed:", error);
        sendJson(response, 500, { error: "An unexpected server error occurred." });
    }
});

async function startServer() {
    await connectDatabase();
    server.listen(PORT, () => {
        console.log(`Body Care Gym server listening on http://localhost:${PORT}`);
    });
}

startServer().catch((error) => {
    console.error("Unable to start the server:", error);
    process.exitCode = 1;
});
