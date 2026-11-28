import { z } from "zod";
import AccountReport from "../models/AccountReport.js";
import User from "../models/User.js";
import { authenticate } from "../middleware/auth.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();

router.post("/", authenticate, async (req, res) => {
  const parsed = z.object({
    targetId: z.string().regex(/^[a-f\d]{24}$/i),
    reason: z.string().trim().min(5).max(300),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose an account and provide a short report reason." });
  if (parsed.data.targetId === req.user.id) return res.status(400).json({ error: "You cannot report your own account." });
  const target = await User.findById(parsed.data.targetId).select("_id");
  if (!target) return res.status(404).json({ error: "Account not found." });
  await AccountReport.create({
    reporter: req.user.id,
    target: target.id,
    reason: parsed.data.reason,
  });
  res.status(201).json({ message: "Thank you. The account report has been sent to platform administrators." });
});

export default router;
