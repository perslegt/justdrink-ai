// api/sipit-generate.js
import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// --- CORS (voor Expo Web dev op :8081) ---
function setCors(req, res) {
  const origin = req.headers.origin || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function readTextFile(relPath) {
  const full = path.join(process.cwd(), relPath);
  return fs.readFileSync(full, "utf8");
}

// Zet je prompt files bv in /prompts
// prompts/sipit_system.txt
// prompts/sipit_user.txt
const SYSTEM_PROMPT = readTextFile("prompts/sipit_system.txt");
const USER_TEMPLATE = readTextFile("prompts/sipit_user.txt");

export default async function handler(req, res) {
  try {
    setCors(req, res);

    // Preflight voor browsers (CORS)
    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Use POST" });
    }

    if (!process.env.OPENAI_API_KEY) {
      return res.status(500).json({ error: "Missing OPENAI_API_KEY" });
    }

    // ---- Body parsing (Vercel geeft meestal al object) ----
    const body = req.body ?? {};
    const category = body.category ?? "normal";
    const playerCount = body.playerCount ?? 2;

    // ---- Validatie + guards ----
    const allowed = ["normal", "duo", "multi", "challenge", "vote", "chain", "rule"];

    const pc = Number.isFinite(playerCount)
      ? Math.max(2, Math.min(30, Number(playerCount)))
      : 2;

    let cat = allowed.includes(category) ? category : "normal";

    // Guard: categorie moet kunnen met het aantal spelers
    if (cat === "duo" && pc < 2) cat = "normal";
    if (cat === "multi" && pc < 3) cat = "normal";
    if (cat === "vote" && pc < 3) cat = "normal";
    if (cat === "chain" && pc < 3) cat = "normal";

    // ---- Prompt inject ----
    const userPrompt = USER_TEMPLATE
      .replaceAll("{category}", cat)
      .replaceAll("{playerCount}", String(pc));

    const resp = await client.chat.completions.create({
      model: "gpt-4.1-mini",
      temperature: 0.9,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      response_format: { type: "json_object" },
    });

    const content = resp.choices?.[0]?.message?.content ?? "{}";

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      // Als het model per ongeluk geen geldige JSON terugstuurt
      parsed = {
        category: cat,
        text_nl: "Iedereen neemt 1 slok.",
        text_en: "Everyone takes 1 sip.",
        fallback: true,
      };
    }

    // ---- Harden response: altijd category en texts ----
    const out = {
      category: (parsed.category && allowed.includes(parsed.category)) ? parsed.category : cat,
      text_nl: typeof parsed.text_nl === "string" ? parsed.text_nl : "Iedereen neemt 1 slok.",
      text_en: typeof parsed.text_en === "string" ? parsed.text_en : "Everyone takes 1 sip.",
      fallback: !!parsed.fallback,
    };

    return res.status(200).json(out);
  } catch (e) {
    const msg = String(e?.message ?? e);

    // Quota / rate limit => geef fallback prompt terug (status 200)
    if (msg.includes("429") || msg.toLowerCase().includes("quota")) {
      return res.status(200).json({
        category: "normal",
        text_nl: "Iedereen die vandaag koffie heeft gedronken: 1 slok.",
        text_en: "Anyone who drank coffee today: 1 sip.",
        fallback: true,
      });
    }

    console.error("sipit-generate error:", e);
    return res.status(500).json({ error: "Failed", detail: msg });
  }
}
