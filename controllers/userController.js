import User from "../models/User.js";

export async function searchUsers(req, res) {
  const { search = "" } = req.query;

  const filter = {
    _id: { $ne: req.userId }, 
    ...(search.trim()
      ? {
          $or: [
            { name: { $regex: search, $options: "i" } },
            { email: { $regex: search, $options: "i" } },
          ],
        }
      : {}),
  };

  const users = await User.find(filter).select("name email").limit(20).lean();

  res.status(200).json({ users });
}