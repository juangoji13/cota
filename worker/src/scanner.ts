import { GoogleGenAI } from '@google/genai';
import {
  deduplicateLegs,
  ScanRequestSchema,
  ScannedTicketSchema,
  type ScannedTicket,
} from '../../src/lib/scanner-schema.js';

const SCANNER_SYSTEM_PROMPT = `Eres un extractor de tickets deportivos para COTA.
Analiza de 1 a 3 capturas de pantalla (pueden ser capturas con scroll solapadas del mismo ticket) de BetPlay, RushBet o Betano.

Devuelve ÚNICAMENTE un objeto JSON con EXACTAMENTE esta estructura y nombres de claves en inglés:
{
  "bookmaker": "BetPlay" | "RushBet" | "Betano",
  "status": "pending" | "live" | "won" | "lost" | "cashout" | "void",
  "is_freebet": boolean,
  "stake": number,
  "total_odds": number,
  "actual_payout": number,
  "legs": [
    {
      "sport": "nba" | "football",
      "league": "NBA" | "Premier League" | "LaLiga" | "Serie A" | "Bundesliga" | "Ligue 1" | "Primeira Liga",
      "match_name": "Equipo Local vs. Equipo Visitante",
      "player_name": "Nombre Jugador" | null,
      "market_type": "Puntos" | "Rebotes" | "Asistencias" | "Triples" | "P+R+A" | "Total de Puntos" | "Ganador" | "Hándicap" | "Ambos anotan" | "Córners" | "Tarjetas" | "Remates totales" | "Remates al arco" | "Atajadas" | "Goles",
      "operator": ">=" | "<=" | "=",
      "target_value": number,
      "leg_odds": number,
      "status": "pending" | "live" | "won" | "lost" | "void",
      "is_bet_builder": boolean,
      "group_odds": number | null
    }
  ]
}

Reglas:
1. Deduplica selecciones repetidas por solapamiento entre capturas.
2. En NBA: "Más de 222.5" es operator ">=" y target_value 222.5; "13+" o "3+" es operator ">=" y target_value 13 o 3; "Ganador" tiene operator "=", target_value 1 y player_name con el equipo elegido; "Hándicap" (ej. "New York Knicks -4.5") tiene market_type "Hándicap", operator ">=", target_value -4.5 y player_name "New York Knicks".
3. En Fútbol: "Tiros al Arco" es market_type "Remates al arco"; "Atajadas de Portero" es market_type "Atajadas".
4. Si el ticket es Freebet / Apuesta Gratis, marca is_freebet=true.
5. Si el ticket ya está liquidado, asigna status="won"|"lost"|"cashout" y actual_payout numérico (0 si está pendiente o en vivo).
6. Nunca devuelvas null en actual_payout (usa 0).`;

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
