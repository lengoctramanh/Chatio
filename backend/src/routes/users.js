import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { listActiveUsers } from '../models/user.js';

export const usersRouter = Router();

usersRouter.get('/', requireAuth, async (req, res) => {
  const users = await listActiveUsers(req.user.id);

  res.set('Cache-Control', 'no-store');

  return res.json({ users });
});