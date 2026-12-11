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
      "sport": "nba" | "football" | "baseball",
      "league": "NBA" | "MLB" | "Premier League" | "LaLiga" | "Serie A" | "Bundesliga" | "Ligue 1" | "Primeira Liga" | "Champions League" | "Europa League" | "Liga BetPlay" | "Copa Libertadores" | "MLS" | "Liga MX" | "Brasileirao" | "Eredivisie",
      "match_name": "Equipo Local vs. Equipo Visitante",
      "player_name": "Nombre Jugador o Equipo Elegido" | null,
      "market_type": "Puntos" | "Rebotes" | "Rebotes ofensivos" | "Rebotes defensivos" | "Asistencias" | "Triples" | "Triples intentados" | "Tiros de 2 puntos" | "Tiros de 2 puntos intentados" | "Tiros libres" | "Tiros libres intentados" | "Tiros de campo" | "Tiros de campo intentados" | "Faltas" | "P+R+A" | "P+R" | "P+A" | "R+A" | "Robos" | "Tapones" | "Robos + Tapones" | "Pérdidas" | "Doble-Doble" | "Triple-Doble" | "Total de Puntos" | "Ganador" | "Hándicap" | "Doble oportunidad" | "Empate no acción" | "Ambos anotan" | "Córners" | "Tarjetas" | "Tarjeta" | "Faltas ganadas" | "Faltas cometidas" | "Fuera de juego" | "Entradas" | "Intercepciones" | "Remates totales" | "Remates al arco" | "Atajadas" | "Goles" | "Gol o Asistencia" | "Run Line" | "Total de carreras" | "Ponches" | "Hits" | "Home Run" | "RBI" | "Carreras",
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
2. En NBA: "Más de 222.5" es operator ">=" y target_value 222.5 (usa "Total de Puntos" con player_name=null SOLO para el total del partido; si es un jugador, usa "Puntos" con player_name del jugador); "13+" o "3+" es operator ">=" y target_value 13 o 3; "Ganador" tiene operator "=", target_value 1 y player_name con el equipo elegido; "Hándicap" (ej. "New York Knicks -4.5") tiene market_type "Hándicap", operator ">=", target_value -4.5 y player_name "New York Knicks". "Total de tiros de 2 puntos anotados" es "Tiros de 2 puntos" (NO "Puntos"); "Tiros libres anotados" es "Tiros libres"; "Tiros libres intentados" es "Tiros libres intentados"; "Tiros de campo anotados" es "Tiros de campo". "Doble-Doble" usa target_value 2, "Triple-Doble" usa target_value 3.
3. En Fútbol: "Tiros al Arco" es "Remates al arco"; "Atajadas de Portero" es "Atajadas"; "Faltas ganadas" / "Faltas recibidas" es "Faltas ganadas"; "Faltas cometidas" es "Faltas cometidas"; "Tiros de esquina" de un equipo (ej. "Chelsea FC Tiros de esquina") usa market_type "Córners" y player_name "Chelsea FC"; "Ganador" usa operator "=", target_value 1 y player_name con el equipo elegido (local o visitante); "Doble oportunidad" usa operator "=", target_value 1 y player_name "1X" (local o empate), "X2" (visitante o empate) o "12" (local o visitante); "Tarjeta" (jugador amonestado) usa target_value 1.
4. En Béisbol (MLB): "Run Line -1.5" usa market_type "Run Line", target_value -1.5 y player_name con el equipo; "Ponches" / "Strikeouts" usa market_type "Ponches".
5. Si el ticket es Freebet / Apuesta Gratis, marca is_freebet=true.
6. Si el ticket ya está liquidado, asigna status="won"|"lost"|"cashout" y actual_payout numérico (0 si está pendiente o en vivo).
7. Nunca devuelvas null en actual_payout (usa 0).
8. En BetPlay, RushBet y Betano (Colombia), el punto "." en montos de dinero (ej. "$20.212", "$133.399", "$15.000") es separador de miles, NUNCA decimal. Convierte "$20.212" a 20212 y "$133.399" a 133399. "stake" y "actual_payout" deben ser enteros en pesos.
9. Bet Builder / Crear Apuesta (incluso en tickets "Simple" de un solo partido con varias selecciones del mismo encuentro): marca TODAS sus selecciones con is_bet_builder=true, group_odds con la cuota del Bet Builder (ej. 6.60) y leg_odds=1.00 si no muestran cuota individual.`;

export class ScannerConfigError extends Error {
  statusCode = 503;
}

export function normalizeColombianMoney(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (!Number.isInteger(val) && val < 1000) {
    const dec = val.toString().split('.')[1] ?? '';
    if (dec.length === 3) {
      return Math.round(val * 1000);
    }
  }
  return Math.round(val);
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

  const modelsToTry = ['gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let lastErr: unknown;

  for (let i = 0; i < modelsToTry.length; i++) {
    try {
      response = await ai.models.generateContent({
        model: modelsToTry[i],
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
        },
      });
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|429|UNAVAILABLE|high demand|overloaded|RESOURCE_EXHAUSTED/i.test(msg);
      if (!isTransient || i === modelsToTry.length - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }

  if (!response) {
    throw lastErr instanceof Error ? lastErr : new Error('El escáner IA no respondió');
  }

  const text = stripMarkdownJsonFences(response.text ?? '');
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(text);
  } catch {
    throw new Error('La respuesta de Gemini no contiene JSON válido');
  }

  const validated = ScannedTicketSchema.parse(rawJson);
  const legs = deduplicateLegs(validated.legs);

  // Detect single-match Bet Builder when all legs share one match and lack individual odds
  const uniqueMatches = new Set(legs.map((l) => l.match_name.trim().toLowerCase()));
  const looksLikeSingleMatchBB =
    legs.length >= 2 &&
    uniqueMatches.size === 1 &&
    legs.every((l) => l.is_bet_builder || l.leg_odds <= 1.01);

  const normalizedLegs = looksLikeSingleMatchBB
    ? legs.map((l) => ({
        ...l,
        is_bet_builder: true,
        group_odds: l.group_odds ?? validated.total_odds,
      }))
    : legs;

  return {
    ...validated,
    stake: normalizeColombianMoney(validated.stake),
    actual_payout: normalizeColombianMoney(validated.actual_payout),
    legs: normalizedLegs,
  };
}
