import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  createChat,
  createGroupChat,
  addParticipants,
  removeParticipant,
  updateGroupInfo,
  getMessages,
  sendMessage,
} from "../controllers/chatController.js";
import upload from "../middleware/chatUpload.js";

const router = express.Router();

router.post("/", protect, createChat);
router.get("/:chatId/messages", protect, getMessages);
router.post(
  "/:chatId/messages",
  protect,              
  upload.single("media"),
  sendMessage
);
router.post("/group", protect, createGroupChat);
router.post("/:chatId/participants", protect, addParticipants);
router.delete("/:chatId/participants/:userId", protect, removeParticipant);
router.patch("/:chatId", protect, updateGroupInfo);

export default router;