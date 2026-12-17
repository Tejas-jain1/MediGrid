import express from 'express';
import { generateInventoryExplanation } from '../services/geminiService.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.post('/explain', async (req, res, next) => {
  try {
    const { contextType, payload } = req.body;
    if (!contextType || !payload) {
      return res.status(400).json({ error: 'contextType and payload are required' });
    }
    const result = await generateInventoryExplanation(contextType, payload);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
