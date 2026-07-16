import { Server } from "socket.io";
import { verifyToken } from "./token.js";

let io;

const onlineCounts = new Map();
export function isUserOnline(userId) {
  return onlineCounts.has(String(userId));
}
export function getOnlineUserIds() {
  return Array.from(onlineCounts.keys());
}
function parseCookie(cookieHeader = "", name) {
  const match = cookieHeader.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}
export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL,
      credentials: true,
    },
  });

  io.use((socket, next) => {
    // Prefer the token sent explicitly by the client (works cross-site,
    // e.g. mobile Safari blocking third-party cookies). Fall back to the
    // cookie for same-site local dev.
    const handshakeToken = socket.handshake.auth?.token;
    const cookieToken = parseCookie(socket.handshake.headers.cookie, "token");
    const token = handshakeToken || cookieToken;

    if (!token) {
      return next(new Error("Not authorized"));
    }

    try {
      const decoded = verifyToken(token);
      socket.userId = decoded.userId || decoded.id;
      next();
    } catch (err) {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const uid = String(socket.userId);

    socket.join(`user:${uid}`);

    const wasOffline = !onlineCounts.has(uid);
    onlineCounts.set(uid, (onlineCounts.get(uid) || 0) + 1);

    socket.emit("onlineUsers", getOnlineUserIds());

    if (wasOffline) {
      io.emit("presenceChanged", { userId: uid, online: true });
    }

    socket.on("joinChat", (chatId) => {
      socket.join(`chat:${chatId}`);
    });

    socket.on("leaveChat", (chatId) => {
      socket.leave(`chat:${chatId}`);
    });

    socket.on("disconnect", () => {
      const remaining = (onlineCounts.get(uid) || 1) - 1;
      if (remaining <= 0) {
        onlineCounts.delete(uid);
        io.emit("presenceChanged", { userId: uid, online: false });
      } else {
        onlineCounts.set(uid, remaining);
      }
    });
  });

  return io;
}

export function getIO() {
  if (!io) {
    throw new Error("Socket.io has not been initialized yet");
  }
  return io;
}