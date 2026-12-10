import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { fetchDsbPlans } from './src/lib/dsbClient.ts';
import {
  DEFAULT_LESSON_SLOTS,
  type LessonSlot,
} from './src/lib/dsbTypes.ts';
import { generateIcs, validateIcs } from './src/lib/icsGenerator.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

interface DsbSession {
  username: string;
  password: string;
  schoolName: string;
  createdAt: number;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const MAX_SESSIONS = 250;
const sessions = new Map<string, DsbSession>();

function pruneSessions(): void {
  const now = Date.now();
  for (const [key, session] of sessions.entries()) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      sessions.delete(key);
    }
  }
  while (sessions.size > MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

function getEnvCredentials(): { username: string; password: string } | null {
  const username = (process.env.DSB_USER ?? '').trim();
  const password = (process.env.DSB_PASS ?? '').trim();
  if (username && password) {
    return { username, password };
  }
  return null;
}

function resolveCredentials(req: express.Request): {
  username: string;
  password: string;
  source: 'env' | 'session';
} | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const session = sessions.get(token);
    if (session && Date.now() - session.createdAt <= SESSION_TTL_MS) {
      return {
        username: session.username,
        password: session.password,
        source: 'session',
      };
    }
  }

  const queryToken =
    typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (queryToken) {
    const session = sessions.get(queryToken);
    if (session && Date.now() - session.createdAt <= SESSION_TTL_MS) {
      return {
        username: session.username,
        password: session.password,
        source: 'session',
      };
    }
  }

  const envCreds = getEnvCredentials();
  if (envCreds) {
    return { ...envCreds, source: 'env' };
  }

  return null;
}

function sanitizeKlasse(raw: unknown): string {
  if (typeof raw !== 'string') return process.env.DSB_DEFAULT_CLASS || '9C';
  const cleaned = raw.trim().slice(0, 40);
  return cleaned || '9C';
}

function sanitizeSlots(raw: unknown): LessonSlot[] {
  if (!Array.isArray(raw)) return DEFAULT_LESSON_SLOTS;
  const valid: LessonSlot[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof item.period === 'number' &&
      item.period >= 1 &&
      item.period <= 14 &&
      typeof item.start === 'string' &&
      /^\d{2}:\d{2}$/.test(item.start) &&
      typeof item.end === 'string' &&
      /^\d{2}:\d{2}$/.test(item.end)
    ) {
      valid.push({ period: item.period, start: item.start, end: item.end });
    }
  }
  return valid.length > 0 ? valid : DEFAULT_LESSON_SLOTS;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/dsb/status', (_req, res) => {
    const envCreds = getEnvCredentials();
    res.json({
      serverConfigured: Boolean(envCreds),
      defaultClass: process.env.DSB_DEFAULT_CLASS || '9C',
      appUrl: process.env.APP_URL || '',
    });
  });

  app.post('/api/dsb/connect', async (req, res) => {
    const username =
      typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!username || !password || username.length > 64 || password.length > 128) {
      res.status(400).json({
        error: 'Bitte gültige DSB-Kennung und Passwort eingeben.',
      });
      return;
    }

    try {
      const plan = await fetchDsbPlans(username, password);
      pruneSessions();
      const token = crypto.randomBytes(24).toString('hex');
      sessions.set(token, {
        username,
        password,
        schoolName: plan.schoolName,
        createdAt: Date.now(),
      });

      res.json({
        token,
        plan,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Verbindung zu DSBmobile fehlgeschlagen.';
      res.status(401).json({ error: message });
    }
  });

  app.post('/api/dsb/disconnect', (req, res) => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      sessions.delete(token);
    }
    res.json({ ok: true });
  });

  app.get('/api/dsb/plans', async (req, res) => {
    const creds = resolveCredentials(req);
    if (!creds) {
      res.status(401).json({
        error: 'Nicht verbunden. Bitte DSB-Zugangsdaten eingeben oder Secrets konfigurieren.',
      });
      return;
    }

    try {
      const plan = await fetchDsbPlans(creds.username, creds.password);
      res.json({ plan, source: creds.source });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Fehler beim Abrufen der DSB-Pläne.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ics/preview', (req, res) => {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    const klasse = sanitizeKlasse(req.body?.klasse);
    const mode = req.body?.mode === 'entfall' ? 'entfall' : 'all';
    const slots = sanitizeSlots(req.body?.slots);

    const { icsText, eventCount } = generateIcs(entries, {
      klasse,
      mode,
      slots,
    });
    const checks = validateIcs(icsText);

    res.json({ icsText, eventCount, checks });
  });

  app.get('/api/calendar.ics', async (req, res) => {
    const creds = resolveCredentials(req);
    if (!creds) {
      res
        .status(401)
        .type('text/plain; charset=utf-8')
        .send(
          'DSB Kalender Sync: Nicht autorisiert. Bitte DSB_USER & DSB_PASS in den Secrets hinterlegen oder einen gültigen Sync-Token verwenden.',
        );
      return;
    }

    const klasse = sanitizeKlasse(req.query.klasse);
    const mode = req.query.mode === 'entfall' ? 'entfall' : 'all';

    try {
      const plan = await fetchDsbPlans(creds.username, creds.password);
      const { icsText } = generateIcs(plan.entries, {
        klasse,
        mode,
        slots: DEFAULT_LESSON_SLOTS,
      });

      res
        .status(200)
        .set({
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': `inline; filename="dsb-${klasse.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'plan'}.ics"`,
          'Cache-Control': 'no-cache, max-age=300',
        })
        .send(icsText);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'DSBmobile Abruf fehlgeschlagen.';
      res.status(502).type('text/plain; charset=utf-8').send(message);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DSB Kalender Sync läuft auf http://0.0.0.0:${PORT}`);
  });
}

startServer();
