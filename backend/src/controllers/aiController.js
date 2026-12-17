import { generateInventoryExplanation } from '../services/geminiService.js';

export async function explainInventory(req, res, next) {
  try {
    const { contextType, payload, id, scenario } = req.body;
    const result = await generateInventoryExplanation(contextType, payload, {
      id,
      user: req.user,
      scenario: scenario || 'baseline',
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}
