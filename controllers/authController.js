import mongoose from "mongoose";
import User from "../models/User.js";
import ChatUser from "../models/ChatUser.js";
import { signToken, verifyToken } from "../utils/token.js";

function setTokenCookie(res, token) {
  res.cookie("token", token, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export async function signup(req, res) {
  const { name, email, password } = req.body;

  const existing = await User.findOne({ email });
  if (existing) {
    return res.status(409).json({ message: "Email already in use." });
  }

  const user = await User.create({ name, email, password });
  const token = signToken(user._id);
  setTokenCookie(res, token);

  res.status(201).json({
    user: { id: user._id, name: user.name, email: user.email },
    token,
  });
}

export async function login(req, res) {
  const { email, password } = req.body;

  const user = await User.findOne({ email });
  if (!user) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const token = signToken(user._id);
  setTokenCookie(res, token);

  res.status(200).json({
    user: { id: user._id, name: user.name, email: user.email },
    token,
  });
}

export async function logout(req, res) {
  res.clearCookie("token", { httpOnly: true });
  res.status(200).json({ message: "Logged out" });
}

export async function getProfile(req, res) {
  const user = await User.findById(req.userId).select("-password");

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const userId = new mongoose.Types.ObjectId(req.userId);
  const chats = await ChatUser.aggregate([
    { $match: { userId } },

    {
      $lookup: {
        from: "chats",
        localField: "chatId",
        foreignField: "_id",
        as: "chat",
      },
    },
    { $unwind: "$chat" },

    {
      $lookup: {
        from: "messages",
        localField: "chat.lastMessage",
        foreignField: "_id",
        as: "lastMessageDoc",
      },
    },
    { $unwind: { path: "$lastMessageDoc", preserveNullAndEmptyArrays: true } },

    {
      $lookup: {
        from: "chatusers",
        localField: "chatId",
        foreignField: "chatId",
        as: "allMembers",
      },
    },

    {
      $lookup: {
        from: "users",
        localField: "allMembers.userId",
        foreignField: "_id",
        as: "memberUsers",
      },
    },

    {
      $lookup: {
        from: "messages",
        let: { chatId: "$chatId", lastReadAt: "$lastReadAt", myId: userId },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$chatId", "$$chatId"] },
                  { $ne: ["$senderId", "$$myId"] },
                  { $gt: ["$createdAt", "$$lastReadAt"] },
                ],
              },
            },
          },
          { $count: "count" },
        ],
        as: "unreadResult",
      },
    },

    {
      $addFields: {
        unreadCount: { $ifNull: [{ $arrayElemAt: ["$unreadResult.count", 0] }, 0] },
        isGroupChat: { $gt: [{ $size: "$allMembers" }, 2] },
        otherMembers: {
          $filter: {
            input: "$memberUsers",
            as: "u",
            cond: { $ne: ["$$u._id", userId] },
          },
        },
      },
    },

    {
      $addFields: {
        otherMemberNames: "$otherMembers.name",
      },
    },
    {
      $addFields: {
        joinedOtherNames: {
          $reduce: {
            input: "$otherMemberNames",
            initialValue: "",
            in: {
              $cond: [
                { $eq: ["$$value", ""] },
                "$$this",
                { $concat: ["$$value", ", ", "$$this"] },
              ],
            },
          },
        },
      },
    },
    {
      $addFields: {
        displayName: {
          $cond: [
            "$isGroupChat",
            {
              $cond: [
                {
                  $ne: [
                    { $trim: { input: { $ifNull: ["$chat.sessionName", ""] } } },
                    "",
                  ],
                },
                "$chat.sessionName",
                "$joinedOtherNames",
              ],
            },
            { $ifNull: [{ $arrayElemAt: ["$otherMemberNames", 0] }, "Unknown"] },
          ],
        },
        sortKey: { $ifNull: ["$lastMessageDoc.createdAt", "$chat.updatedAt"] },
      },
    },

    { $sort: { sortKey: -1 } },

    {
      $project: {
        _id: 0,
        id: "$chat._id",
        sessionName: "$displayName",
        sessionImage: "$chat.sessionImage",
        unreadCount: 1,
        participantIds: "$otherMembers._id",
        lastMessage: {
          $cond: [
            { $ifNull: ["$lastMessageDoc._id", false] },
            {
              text: "$lastMessageDoc.message",
              type: "$lastMessageDoc.messageType",
              senderId: "$lastMessageDoc.senderId",
              at: "$lastMessageDoc.createdAt",
            },
            null,
          ],
        },
      },
    },
  ]);

  res.status(200).json({ user, chats });
}