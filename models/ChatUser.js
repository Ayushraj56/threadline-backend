import mongoose from "mongoose";

const chatUserSchema = new mongoose.Schema(
  {
    chatId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Chat",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    lastReadAt: {
      type: Date,
      default: () => new Date(),
    },
  },
  { timestamps: true }
);

chatUserSchema.index({ chatId: 1, userId: 1 }, { unique: true });

export default mongoose.model("ChatUser", chatUserSchema);