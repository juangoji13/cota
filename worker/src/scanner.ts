import { GoogleGenAI } from '@google/genai';
import {
  deduplicateLegs,
  ScanRequestSchema,
  ScannedTicketSchema,
  type ScannedTicket,
} from '../../src/lib/scanner-schema.js';

const SCANNER_SYSTEM_PROMPT = `Eres un extractor de tickets deportivos para COTA.
Analiza de 1 a 3 capturas de pantalla (pueden ser capturas con scroll solapadas del mismo ticket).
Reconoce formatos de BetPlay, RushBet y Betano.
Reglas estrictas:
1. Deduplica selecciones repetidas por solapamiento entre capturas.
2. Si hay múltiples selecciones del mismo partido marcadas como Bet Builder / Crear Apuesta, marca is_bet_builder=true y asigna group_odds.
3. Si el ticket es Freebet / Apuesta Gratis, marca is_freebet=true.
4. Si el ticket ya está liquidado (Ganado, Perdido, Cash Out), asigna status='won'|'lost'|'cashout' y actual_payout correspondiente.
5. Mercados soportados: NBA (Ganador, Hándicap, Total puntos, Puntos, Rebotes, Asistencias, Triples, P+R+A) y Fútbol (Ganador 1X2, Doble oportunidad, Ambos anotan, Más/Menos goles, Córners, Tarjetas, Goles, Asistencias, Remates totales, Remates al arco).
Devuelve ÚNICAMENTE un JSON válido que cumpla el esquema.`;

export class ScannerConfigError extends Error {
  statusCode = 503;
}

export function stripMarkdownJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

export async function scanTicketImages(
  rawBody: unknown,
  apiKey = process.env.GEMINI_API_KEY
): Promise<ScannedTicket> {
  const parsedRequest = ScanRequestSchema.parse(rawBody);

  if (!apiKey || apiKey === 'your-gemini-api-key') {
    throw new ScannerConfigError('GEMINI_API_KEY no configurada en el servidor');
  }

  const ai = new GoogleGenAI({ apiKey });
  const parts = [
    { text: SCANNER_SYSTEM_PROMPT },
    ...parsedRequest.images.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64,
      },
    })),
  ];

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
    },
  });

  const text = stripMarkdownJsonFences(response.text ?? '');
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(text);
  } catch {
    throw new Error('La respuesta de Gemini no contiene JSON válido');
  }

  const validated = ScannedTicketSchema.parse(rawJson);

  return {
    ...validated,
    legs: deduplicateLegs(validated.legs),
  };
}
