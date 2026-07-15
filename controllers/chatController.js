import Chat from "../models/Chat.js";
import ChatUser from "../models/ChatUser.js";
import Message from "../models/Message.js";
import { getIO } from "../utils/socket.js";

export async function createChat(req, res) {
  const { participantId, sessionName, sessionImage } = req.body;

  if (!participantId) {
    return res.status(400).json({ message: "participantId is required" });
  }

  const myMemberships = await ChatUser.find({ userId: req.userId }).select("chatId");
  const myChatIds = myMemberships.map((m) => m.chatId);

  const existing = await ChatUser.findOne({
    chatId: { $in: myChatIds },
    userId: participantId,
  });

  if (existing) {
    return res.status(200).json({ chatId: existing.chatId, existing: true });
  }

  const chat = await Chat.create({
    sessionName: sessionName || "",
    sessionImage: sessionImage || "",
  });

  await ChatUser.insertMany([
    { chatId: chat._id, userId: req.userId },
    { chatId: chat._id, userId: participantId },
  ]);

  const io = getIO();
  io.to(`user:${participantId}`).emit("chatUpdated", { chatId: chat._id });

  res.status(201).json({ chatId: chat._id, existing: false });
}

export async function getMessages(req, res) {
  const { chatId } = req.params;
  const { before, limit } = req.query;

  const membership = await ChatUser.findOne({ chatId, userId: req.userId });
  if (!membership) {
 return res.status(403).json({ message: "Not a member of this chat" });
  }

  const pageSize = Math.min(Number(limit) || 30, 100);

  const filter = { chatId };
  if (before) {
    filter.createdAt = { $lt: new Date(before) };
  }

  const page = await Message.find(filter)
    .sort({ createdAt: -1 })
    .limit(pageSize + 1)
    .lean();

  const hasMore = page.length > pageSize;
  const messages = page.slice(0, pageSize).reverse();

  if (!before) {
    membership.lastReadAt = new Date();
    await membership.save();
  }

  res.status(200).json({ messages, hasMore });
}

export async function sendMessage(req, res) {
  const { chatId } = req.params;
  const { message } = req.body;

  if (!message?.trim() && !req.file) {
    return res.status(400).json({ message: "Message text or a file is required" });
  }

  const membership = await ChatUser.findOne({ chatId, userId: req.userId });
  if (!membership) {
    return res.status(403).json({ message: "Not a member of this chat" });
  }

  let messageType = "text";
  let mediaUrl = "";
  let fileName = "";
  let fileSize = 0;

  if (req.file) {
    mediaUrl = `/uploads/chat/${req.file.filename}`;
    fileName = req.file.originalname;
    fileSize = req.file.size;

    if (req.file.mimetype.startsWith("image/")) messageType = "image";
    else if (req.file.mimetype.startsWith("video/")) messageType = "video";
    else if (req.file.mimetype.startsWith("audio/")) messageType = "audio";
    else messageType = "file";
  }

  const newMessage = await Message.create({
    chatId,
    senderId: req.userId,
    message: message?.trim() || "",
    messageType,
    mediaUrl,
    fileName,
    fileSize,
  });

  await Chat.findByIdAndUpdate(chatId, { lastMessage: newMessage._id });

  const io = getIO();
  io.to(`chat:${chatId}`).emit("newMessage", newMessage);

  const members = await ChatUser.find({ chatId }).select("userId");
  members.forEach((m) => {
    if (String(m.userId) !== String(req.userId)) {
      io.to(`user:${m.userId}`).emit("chatUpdated", { chatId });
    }
  });

  res.status(201).json({ message: newMessage });
}


export async function createGroupChat(req, res) {
  const { participantIds, sessionName, sessionImage } = req.body;

  if (!Array.isArray(participantIds) || participantIds.length < 2) {
    return res.status(400).json({ message: "A group needs at least 2 other participants" });
  }
  if (!sessionName?.trim()) {
    return res.status(400).json({ message: "Group name is required" });
  }

  const chat = await Chat.create({
    sessionName: sessionName.trim(),
    sessionImage: sessionImage || "",
    isGroup: true,
    createdBy: req.userId,
    admins: [req.userId],
  });

  const allMemberIds = [...new Set([req.userId, ...participantIds])];
  await ChatUser.insertMany(
    allMemberIds.map((userId) => ({ chatId: chat._id, userId }))
  );

  const io = getIO();
  allMemberIds.forEach((userId) => {
    if (String(userId) !== String(req.userId)) {
      io.to(`user:${userId}`).emit("chatUpdated", { chatId: chat._id });
    }
  });

  res.status(201).json({ chatId: chat._id });
}

export async function addParticipants(req, res) {
  const { chatId } = req.params;
  const { userIds } = req.body;

  const chat = await Chat.findById(chatId);
  if (!chat?.isGroup) {
    return res.status(400).json({ message: "Not a group chat" });
  }

  const membership = await ChatUser.findOne({ chatId, userId: req.userId });
  if (!membership || !chat.admins.some((a) => String(a) === String(req.userId))) {
    return res.status(403).json({ message: "Only group admins can add members" });
  }

  const existing = await ChatUser.find({ chatId }).select("userId");
  const existingIds = new Set(existing.map((e) => String(e.userId)));
  const newIds = userIds.filter((id) => !existingIds.has(String(id)));

  if (newIds.length === 0) {
    return res.status(200).json({ message: "No new members to add" });
  }

  await ChatUser.insertMany(newIds.map((userId) => ({ chatId, userId })));

  const io = getIO();
  newIds.forEach((userId) => io.to(`user:${userId}`).emit("chatUpdated", { chatId }));
  io.to(`chat:${chatId}`).emit("chatUpdated", { chatId });

  res.status(200).json({ addedCount: newIds.length });
}

export async function removeParticipant(req, res) {
  const { chatId, userId } = req.params;

  const chat = await Chat.findById(chatId);
  if (!chat?.isGroup) {
    return res.status(400).json({ message: "Not a group chat" });
  }

  const isAdmin = chat.admins.some((a) => String(a) === String(req.userId));
  const isSelfLeaving = String(userId) === String(req.userId);

  if (!isAdmin && !isSelfLeaving) {
    return res.status(403).json({ message: "Only admins can remove other members" });
  }

  await ChatUser.deleteOne({ chatId, userId });
  chat.admins = chat.admins.filter((a) => String(a) !== String(userId));
  await chat.save();

  const io = getIO();
  io.to(`chat:${chatId}`).emit("chatUpdated", { chatId });
  io.to(`user:${userId}`).emit("chatUpdated", { chatId, removed: true });

  res.status(200).json({ message: "Removed" });
}

export async function updateGroupInfo(req, res) {
  const { chatId } = req.params;
  const { sessionName, sessionImage } = req.body;

  const chat = await Chat.findById(chatId);
  if (!chat?.isGroup) {
    return res.status(400).json({ message: "Not a group chat" });
  }
  if (!chat.admins.some((a) => String(a) === String(req.userId))) {
    return res.status(403).json({ message: "Only admins can update group info" });
  }

  if (sessionName?.trim()) chat.sessionName = sessionName.trim();
  if (sessionImage) chat.sessionImage = sessionImage;
  await chat.save();

  const io = getIO();
  io.to(`chat:${chatId}`).emit("chatUpdated", { chatId });

  res.status(200).json({ chat });
}