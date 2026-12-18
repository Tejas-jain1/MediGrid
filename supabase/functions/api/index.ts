import app from './src/app.js';

const port = Number(Deno.env.get('PORT') || 8000);

app.listen(port, () => {
  console.log(`MediGrid Supabase Edge API listening on port ${port}`);
});
