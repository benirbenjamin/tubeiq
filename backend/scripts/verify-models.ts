/**
 * Verifies the AI configuration.
 * Usage: npm run ai:verify
 *
 * - DeepSeek (text/analysis): lists models if possible and runs a tiny
 *   json_object call with DEEPSEEK_MODEL (default: deepseek-chat).
 * - OpenAI (image generation): lists models and checks OPENAI_IMAGE_MODEL.
 *
 * Set AI_TEXT_PROVIDER=openai to validate an OpenAI text model instead.
 */
import "dotenv/config";
import OpenAI from "openai";
import { z } from "zod";

const deepseekKey = process.env.DEEPSEEK_API_KEY;
const openaiKey = process.env.OPENAI_API_KEY;
const useOpenAIText = process.env.AI_TEXT_PROVIDER === "openai" || !deepseekKey;

async function listModels(client: OpenAI, label: string): Promise<string[]> {
  try {
    const models = await client.models.list();
    const ids = models.data.map((m) => m.id).sort();
    console.log(`\n✅ ${ids.length} ${label} models available:\n`);
    for (const id of ids) console.log(`   - ${id}`);
    return ids;
  } catch (err) {
    console.log(`\n⚠️  Could not list ${label} models: ${(err as Error).message}`);
    return [];
  }
}

async function verifyText() {
  if (useOpenAIText) {
    if (!openaiKey) {
      console.error("\n❌ No text provider key found. Set DEEPSEEK_API_KEY (recommended) or OPENAI_API_KEY.");
      process.exit(1);
    }
    const client = new OpenAI({ apiKey: openaiKey });
    const ids = await listModels(client, "OpenAI");
    const model = process.env.OPENAI_MODEL;
    if (!model) {
      console.error("\n❌ AI_TEXT_PROVIDER=openai but OPENAI_MODEL is not set.");
      process.exit(1);
    }
    console.log(`${ids.includes(model) ? "✅" : "⚠️ "} text model "${model}" ${ids.includes(model) ? "found" : "not in list (may still work)"}`);
    await testJson(client, model, "OpenAI text");
  } else {
    const baseURL = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
    const client = new OpenAI({ apiKey: deepseekKey, baseURL });
    const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
    console.log(`\nUsing DeepSeek for analysis at ${baseURL}`);
    const ids = await listModels(client, "DeepSeek");
    if (ids.length) {
      console.log(`${ids.includes(model) ? "✅" : "⚠️ "} text model "${model}" ${ids.includes(model) ? "found" : "not in list (may still work)"}`);
    }
    await testJson(client, model, "DeepSeek");
  }
}

async function testJson(client: OpenAI, model: string, label: string) {
  try {
    const schema = z.object({ ok: z.boolean(), message: z.string() });
    const res = await client.chat.completions.create({
      model,
      messages: [
        {
          role: "system",
          content:
            "Return ONLY a JSON object with keys ok (boolean) and message (string). No markdown.",
        },
        { role: "user", content: "Reply with ok=true and a short message." },
      ],
      response_format: { type: "json_object" },
    });
    const parsed = schema.parse(JSON.parse(res.choices[0]?.message?.content ?? "{}"));
    console.log(`✅ ${label} JSON call works:`, parsed);
  } catch (err) {
    console.error(`❌ ${label} JSON call failed: ${(err as Error).message}`);
    process.exit(1);
  }
}

async function verifyImage() {
  const imageModel = process.env.OPENAI_IMAGE_MODEL;
  if (!openaiKey) {
    console.error("\n❌ OPENAI_API_KEY is required for image generation.");
    process.exit(1);
  }
  const client = new OpenAI({ apiKey: openaiKey, baseURL: process.env.OPENAI_IMAGE_BASE_URL || undefined });
  const ids = await listModels(client, "OpenAI");
  if (!imageModel) {
    console.error("\n❌ OPENAI_IMAGE_MODEL is not set (e.g. gpt-image-1).");
    process.exit(1);
  }
  console.log(`${ids.includes(imageModel) ? "✅" : "⚠️ "} image model "${imageModel}" ${ids.includes(imageModel) ? "found" : "not listed (image models are often omitted; still try it)"}`);
}

async function main() {
  if (!deepseekKey && !openaiKey) {
    console.error("❌ Set DEEPSEEK_API_KEY (analysis) and OPENAI_API_KEY (images).");
    process.exit(1);
  }
  await verifyText();
  await verifyImage();
  console.log("\nDone. Put the verified ids into DEEPSEEK_MODEL and OPENAI_IMAGE_MODEL.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
