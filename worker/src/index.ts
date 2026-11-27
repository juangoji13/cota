import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { runLiveCycle } from './live-engine.js';
import { scanTicketImages } from './scanner.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '8mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'cota-worker' });
});

app.post('/api/scan', async (req, res) => {
  try {
    const ticket = await scanTicketImages(req.body);
    res.json(ticket);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error procesando capturas';
    res.status(400).json({ error: message });
  }
});

const port = Number(process.env.WORKER_PORT || 8787);
const pollIntervalMs = Math.max(40_000, Number(process.env.LIVE_POLL_INTERVAL_MS || 45_000));

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    console.log(`[COTA Worker] listening on http://localhost:${port}`);
  });

  // Sleep-mode live loop: 0 external calls when activeLegs is empty
  setInterval(async () => {
    try {
      await runLiveCycle([]);
    } catch (err) {
      console.error('[COTA Live Loop]', err);
    }
  }, pollIntervalMs);
}

export { app };
