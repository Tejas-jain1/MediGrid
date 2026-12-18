import express from 'express';
import { explainInventory } from '../controllers/aiController.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import { aiExplainSchema } from '../validators/schemas.js';

const router = express.Router();
router.use(requireAuth);

router.post('/explain', aiLimiter, validateBody(aiExplainSchema), explainInventory);

export default router;
