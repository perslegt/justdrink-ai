import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

function readPromptFile(relPath) {
  const full = path.join(process.cwd(), relPath);
  return fs.readFileSync(full, "utf8");
}

const SYSTEM_PROMPT = readPromptFile("prompts/sipit_system.txt");
const USER_TEMPLATE = readPromptFile("prompts/sipit_user.txt");

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
    if (!process.env.OPENAI_API_KEY) return res.status(500).json({ error: "Missing OPENAI_API_KEY" });

    const { category = "normal", playerCount = 2 } = req.body ?? {};

    // simpele validatie
    const allowed = ["normal", "duo", "multi", "challenge", "vote", "chain", "rule"];
    const cat = allowed.includes(category) ? category : "normal";
    if (cat === "duo" && pc < 2) cat = "normal";
    if (cat === "multi" && pc < 3) cat = "normal";
    if (cat === "vote" && pc < 3) cat = "normal";
    if (cat === "chain" && pc < 3) cat = "normal";
    const pc = Number.isFinite(playerCount) ? Math.max(2, Math.min(30, Number(playerCount))) : 2;

    // inject context in user prompt
    const userPrompt = USER_TEMPLATE
      .replace("{category}", cat)
      .replace("{playerCount}", String(pc));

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
    const parsed = JSON.parse(content);

    return res.status(200).json(parsed);
  } catch (e) {
    const msg = String(e?.message ?? e);

    // fallback bij quota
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
