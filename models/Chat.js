import mongoose from "mongoose";

const chatSchema = new mongoose.Schema(
  {
    sessionName: { type: String, trim: true, default: "" },
    sessionImage: { type: String, default: "" },
    isGroup: { type: Boolean, default: false },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    admins: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.model("Chat", chatSchema);