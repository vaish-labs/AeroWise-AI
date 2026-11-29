import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateAssistantReply,
  generateGreenAlternativesExplanation,
  generateIndoorAdvisorExplanation,
  generatePlannerExplanations,
  GeminiServiceError,
  type AssistantContextPayload,
  type AssistantHistoryMessage,
  type AssistantHourlyWindow,
  type AssistantMetricContext,
  type GreenAlternativesExplainInput,
  type IndoorAdvisorExplainInput,
  type PlannerExplainInput,
} from './server/geminiService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_MESSAGE_LENGTH = 1500;
const MAX_HISTORY_ITEMS = 12;
const MAX_HISTORY_ITEM_LENGTH = 4000;
const PORT = Number(process.env.PORT) || 3000;

function toOptionalFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function toSafeString(val: unknown, maxLen = 200): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function sanitizeContext(raw: unknown): AssistantContextPayload {
  const empty: AssistantContextPayload = {
    location: null,
    currentTimeIso: null,
    fetchedAtIso: null,
    sourceAttribution: null,
    metrics: [],
    hourlyPreview: [],
    hourlyStats: null,
    profile: null,
  };

  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;

  let location: AssistantContextPayload['location'] = null;
  if (obj.location && typeof obj.location === 'object') {
    const loc = obj.location as Record<string, unknown>;
    const name = toSafeString(loc.name, 120);
    const country = toSafeString(loc.country, 120);
    const lat = toOptionalFiniteNumber(loc.latitude);
    const lon = toOptionalFiniteNumber(loc.longitude);
    if (name && country && lat !== null && lon !== null) {
      location = {
        name,
        region: toSafeString(loc.region, 120),
        country,
        latitude: lat,
        longitude: lon,
        timezone: toSafeString(loc.timezone, 80),
      };
    }
  }

  const metrics: AssistantMetricContext[] = [];
  if (Array.isArray(obj.metrics)) {
    for (const item of obj.metrics.slice(0, 6)) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const id = toSafeString(m.id, 24);
      const label = toSafeString(m.label, 40);
      const unit = toSafeString(m.unit, 20) || 'µg/m³';
      const status = toSafeString(m.status, 30) || 'Unavailable';
      if (id && label) {
        metrics.push({
          id,
          label,
          value: toOptionalFiniteNumber(m.value),
          unit,
          status,
        });
      }
    }
  }

  const hourlyPreview: AssistantHourlyWindow[] = [];
  if (Array.isArray(obj.hourlyPreview)) {
    for (const item of obj.hourlyPreview.slice(0, 12)) {
      if (!item || typeof item !== 'object') continue;
      const h = item as Record<string, unknown>;
      const timeLabel = toSafeString(h.timeLabel, 40);
      if (!timeLabel) continue;
      hourlyPreview.push({
        timeLabel,
        pm25: toOptionalFiniteNumber(h.pm25),
        pm10: toOptionalFiniteNumber(h.pm10),
        no2: toOptionalFiniteNumber(h.no2),
        o3: toOptionalFiniteNumber(h.o3),
      });
    }
  }

  let hourlyStats: AssistantContextPayload['hourlyStats'] = null;
  if (obj.hourlyStats && typeof obj.hourlyStats === 'object') {
    const hs = obj.hourlyStats as Record<string, unknown>;
    const totalHours = toOptionalFiniteNumber(hs.totalHours);
    if (totalHours !== null && totalHours > 0) {
      hourlyStats = {
        pm25Min: toOptionalFiniteNumber(hs.pm25Min),
        pm25Max: toOptionalFiniteNumber(hs.pm25Max),
        pm10Min: toOptionalFiniteNumber(hs.pm10Min),
        pm10Max: toOptionalFiniteNumber(hs.pm10Max),
        totalHours: Math.min(96, Math.round(totalHours)),
      };
    }
  }

  let profile: AssistantContextPayload['profile'] = null;
  if (obj.profile && typeof obj.profile === 'object') {
    const p = obj.profile as Record<string, unknown>;
    const prefs = Array.isArray(p.lifestylePreferences)
      ? p.lifestylePreferences
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 10)
      : undefined;

    profile = {
      city: toSafeString(p.city, 120),
      householdSize: toOptionalFiniteNumber(p.householdSize) ?? undefined,
      transportationMethod: toSafeString(p.transportationMethod, 80),
      dailyOutdoorActivity: toSafeString(p.dailyOutdoorActivity, 80),
      householdBudget: toSafeString(p.householdBudget, 80),
      lifestylePreferences: prefs,
    };
  }

  return {
    location,
    currentTimeIso: toSafeString(obj.currentTimeIso, 60) ?? null,
    fetchedAtIso: toSafeString(obj.fetchedAtIso, 60) ?? null,
    sourceAttribution: toSafeString(obj.sourceAttribution, 160) ?? null,
    metrics,
    hourlyPreview,
    hourlyStats,
    profile,
  };
}

function sanitizeHistory(raw: unknown): AssistantHistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: AssistantHistoryMessage[] = [];
  for (const item of raw.slice(-MAX_HISTORY_ITEMS)) {
    if (!item || typeof item !== 'object') continue;
    const msg = item as Record<string, unknown>;
    const role = msg.role === 'assistant' ? 'assistant' : msg.role === 'user' ? 'user' : null;
    if (!role || typeof msg.content !== 'string') continue;
    const content = msg.content.trim().slice(0, MAX_HISTORY_ITEM_LENGTH);
    if (content) {
      cleaned.push({ role, content });
    }
  }
  return cleaned;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'aerowise-ai',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({
          error: 'Invalid JSON request payload.',
          code: 'INVALID_PAYLOAD',
          retryable: false,
        });
        return;
      }

      if (typeof body.message !== 'string') {
        res.status(400).json({
          error: 'Message must be a text string.',
          code: 'INVALID_MESSAGE',
          retryable: false,
        });
        return;
      }

      const trimmedMessage = body.message.trim();
      if (!trimmedMessage) {
        res.status(400).json({
          error: 'Please enter a question before sending.',
          code: 'EMPTY_MESSAGE',
          retryable: false,
        });
        return;
      }

      if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
        res.status(400).json({
          error: `Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).`,
          code: 'MESSAGE_TOO_LONG',
          retryable: false,
        });
        return;
      }

      const history = sanitizeHistory(body.history);
      const context = sanitizeContext(body.context);

      const result = await generateAssistantReply({
        message: trimmedMessage,
        history,
        context,
      });

      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          retryable: err.retryable,
        });
        return;
      }

      res.status(500).json({
        error: 'An unexpected error occurred while processing your request.',
        code: 'INTERNAL_ERROR',
        retryable: true,
      });
    }
  });

  app.post('/api/planner/explain', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({
          error: 'Invalid JSON request payload.',
          code: 'INVALID_PAYLOAD',
          retryable: false,
        });
        return;
      }

      const sanitizedContext = sanitizeContext({
        location: body.location,
        currentTimeIso: body.currentTimeIso,
        fetchedAtIso: body.fetchedAtIso,
        metrics: body.metrics,
        profile: body.profile,
      });

      if (!sanitizedContext.location) {
        res.status(400).json({
          error: 'A valid location is required to generate planner explanations.',
          code: 'MISSING_LOCATION',
          retryable: false,
        });
        return;
      }

      const rawPlan = body.planSummary as Record<string, unknown> | undefined;
      if (!rawPlan || typeof rawPlan !== 'object' || !Array.isArray(rawPlan.slots)) {
        res.status(400).json({
          error: 'Valid schedule slots are required.',
          code: 'INVALID_PLAN',
          retryable: false,
        });
        return;
      }

      const cleanSlots: PlannerExplainInput['planSummary']['slots'] = [];
      for (const rawSlot of rawPlan.slots.slice(0, 6)) {
        if (!rawSlot || typeof rawSlot !== 'object') continue;
        const s = rawSlot as Record<string, unknown>;
        const slotId = toSafeString(s.slotId, 40);
        const slotLabel = toSafeString(s.slotLabel, 40);
        const suggestedTime = toSafeString(s.suggestedTime, 40);
        const environment = toSafeString(s.environment, 40);
        const condition = toSafeString(s.condition, 30);
        const activity = toSafeString(s.activity, 160);
        if (!slotId || !slotLabel || !suggestedTime || !environment || !condition || !activity) {
          continue;
        }
        cleanSlots.push({
          slotId,
          slotLabel,
          suggestedTime,
          environment,
          condition,
          activity,
          pm25Avg: toOptionalFiniteNumber(s.pm25Avg),
          pm10Avg: toOptionalFiniteNumber(s.pm10Avg),
          no2Avg: toOptionalFiniteNumber(s.no2Avg),
          o3Avg: toOptionalFiniteNumber(s.o3Avg),
        });
      }

      if (cleanSlots.length === 0) {
        res.status(400).json({
          error: 'At least one schedule slot is required.',
          code: 'EMPTY_PLAN',
          retryable: false,
        });
        return;
      }

      const input: PlannerExplainInput = {
        location: sanitizedContext.location,
        currentTimeIso: sanitizedContext.currentTimeIso,
        fetchedAtIso: sanitizedContext.fetchedAtIso,
        metrics: sanitizedContext.metrics,
        profile: sanitizedContext.profile,
        planSummary: {
          outlookHeadline:
            toSafeString(rawPlan.outlookHeadline, 140) || 'Daily Air Quality Outlook',
          outlookSummary:
            toSafeString(rawPlan.outlookSummary, 500) || 'Rule-based daily schedule',
          slots: cleanSlots,
        },
      };

      const explanation = await generatePlannerExplanations(input);
      res.json(explanation);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          retryable: err.retryable,
        });
        return;
      }

      res.status(500).json({
        error: 'An unexpected error occurred while generating planner explanations.',
        code: 'INTERNAL_ERROR',
        retryable: true,
      });
    }
  });

  app.post('/api/indoor-advisor/explain', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({
          error: 'Invalid JSON request payload.',
          code: 'INVALID_PAYLOAD',
          retryable: false,
        });
        return;
      }

      const selectedRooms = Array.isArray(body.selectedRooms)
        ? body.selectedRooms
            .filter((r): r is string => typeof r === 'string')
            .map((r) => r.trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 6)
        : [];

      if (selectedRooms.length === 0) {
        res.status(400).json({
          error: 'At least one selected room is required.',
          code: 'MISSING_ROOMS',
          retryable: false,
        });
        return;
      }

      const rawAnswers = body.assessmentAnswers as Record<string, unknown> | undefined;
      if (!rawAnswers || typeof rawAnswers !== 'object') {
        res.status(400).json({
          error: 'Assessment answers are required.',
          code: 'MISSING_ANSWERS',
          retryable: false,
        });
        return;
      }

      const cleanStringArray = (val: unknown, maxItems = 8): string[] =>
        Array.isArray(val)
          ? val
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, maxItems)
          : [];

      const sanitizedContext = sanitizeContext({
        location: body.location,
        profile: body.profile,
      });

      const rawSources = Array.isArray(body.identifiedSources)
        ? body.identifiedSources.slice(0, 8)
        : [];
      const identifiedSources: IndoorAdvisorExplainInput['identifiedSources'] = [];
      for (const item of rawSources) {
        if (!item || typeof item !== 'object') continue;
        const s = item as Record<string, unknown>;
        const sourceName = toSafeString(s.sourceName, 120);
        const relevance = toSafeString(s.relevance, 40);
        if (sourceName && relevance) {
          identifiedSources.push({
            sourceName,
            relevance,
            affectedRooms: cleanStringArray(s.affectedRooms, 6),
          });
        }
      }

      const rawRecs = Array.isArray(body.topRecommendations)
        ? body.topRecommendations.slice(0, 8)
        : [];
      const topRecommendations: IndoorAdvisorExplainInput['topRecommendations'] = [];
      for (const item of rawRecs) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const title = toSafeString(r.title, 160);
        const priority = toSafeString(r.priority, 40);
        const category = toSafeString(r.category, 40);
        if (title && priority && category) {
          topRecommendations.push({ title, priority, category });
        }
      }

      const rawVent = (body.ventilationContext ?? {}) as Record<string, unknown>;

      const input: IndoorAdvisorExplainInput = {
        selectedRooms,
        assessmentAnswers: {
          cookingFuel: toSafeString(rawAnswers.cookingFuel, 40) || 'skipped',
          pollutionSources: cleanStringArray(rawAnswers.pollutionSources, 8),
          windowFrequency: toSafeString(rawAnswers.windowFrequency, 40) || 'skipped',
          mechanicalVentilation: Boolean(rawAnswers.mechanicalVentilation),
          kitchenExhaust: Boolean(rawAnswers.kitchenExhaust),
          airFiltration: toSafeString(rawAnswers.airFiltration, 40) || 'skipped',
          concerns: cleanStringArray(rawAnswers.concerns, 8),
        },
        identifiedSources,
        topRecommendations,
        ventilationContext: {
          outdoorDataAvailable: Boolean(rawVent.outdoorDataAvailable),
          statusLabel:
            toSafeString(rawVent.statusLabel, 140) ||
            'Outdoor air-quality context unavailable',
          pm25Summary: toSafeString(rawVent.pm25Summary, 160) || 'PM2.5: Unavailable',
          pm10Summary: toSafeString(rawVent.pm10Summary, 160) || 'PM10: Unavailable',
          cleanerWindowNote: toSafeString(rawVent.cleanerWindowNote, 240) ?? null,
        },
        location: sanitizedContext.location,
        profile: sanitizedContext.profile,
      };

      const explanation = await generateIndoorAdvisorExplanation(input);
      res.json(explanation);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          retryable: err.retryable,
        });
        return;
      }

      res.status(500).json({
        error:
          'An unexpected error occurred while generating indoor advisor explanations.',
        code: 'INTERNAL_ERROR',
        retryable: true,
      });
    }
  });

  app.post('/api/green-alternatives/explain', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({
          error: 'Invalid JSON request payload.',
          code: 'INVALID_PAYLOAD',
          retryable: false,
        });
        return;
      }

      const categoryLabel = toSafeString(body.categoryLabel, 60);
      const currentHabitLabel = toSafeString(body.currentHabitLabel, 100);
      if (!categoryLabel || !currentHabitLabel) {
        res.status(400).json({
          error: 'Category and current habit labels are required.',
          code: 'MISSING_CATEGORY_OR_HABIT',
          retryable: false,
        });
        return;
      }

      const rawComparisons = Array.isArray(body.comparisons)
        ? body.comparisons.slice(0, 6)
        : [];
      const comparisons: GreenAlternativesExplainInput['comparisons'] = [];
      for (const item of rawComparisons) {
        if (!item || typeof item !== 'object') continue;
        const c = item as Record<string, unknown>;
        const title = toSafeString(c.title, 160);
        const affordability = toSafeString(c.affordability, 40) || 'Low cost';
        const easeOfAdoption =
          toSafeString(c.easeOfAdoption, 40) || 'Moderate effort';
        const qualitativeBenefit = toSafeString(c.qualitativeBenefit, 220) || '';
        if (title) {
          comparisons.push({
            title,
            affordability,
            easeOfAdoption,
            qualitativeBenefit,
            estimatedDifference: toSafeString(c.estimatedDifference, 120) ?? null,
          });
        }
      }

      if (comparisons.length === 0) {
        res.status(400).json({
          error: 'At least one alternative comparison is required.',
          code: 'MISSING_COMPARISONS',
          retryable: false,
        });
        return;
      }

      const sanitizedContext = sanitizeContext({
        location: body.location,
        profile: body.profile,
      });

      const explanation = await generateGreenAlternativesExplanation({
        categoryLabel,
        currentHabitLabel,
        comparisons,
        location: sanitizedContext.location,
        profile: sanitizedContext.profile,
      });

      res.json(explanation);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          retryable: err.retryable,
        });
        return;
      }

      res.status(500).json({
        error:
          'An unexpected error occurred while generating green alternatives explanations.',
        code: 'INTERNAL_ERROR',
        retryable: true,
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroWise AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AeroWise AI server:', err);
  process.exit(1);
});
