/**
 * Verifies the OpenAI model identifiers configured in the environment.
 * Usage: npm run ai:verify
 *
 * This lists models accessible to your API key and checks that OPENAI_MODEL
 * and OPENAI_IMAGE_MODEL exist. It then performs a tiny structured call to
 * confirm the model supports JSON-schema structured outputs.
 */
import "dotenv/config";
import OpenAI from "openai";
import { z } from "zod";
import { zodResponseFormat } from "openai/helpers/zod";

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("❌ OPENAI_API_KEY is not set.");
    process.exit(1);
  }

  const client = new OpenAI({ apiKey });
  const models = await client.models.list();
  const ids = models.data.map((m) => m.id).sort();

  console.log(`\n✅ ${ids.length} models available to this key:\n`);
  for (const id of ids) console.log(`   - ${id}`);

  const wanted = [process.env.OPENAI_MODEL, process.env.OPENAI_IMAGE_MODEL].filter(Boolean) as string[];
  if (!wanted.length) {
    console.error("\n❌ OPENAI_MODEL / OPENAI_IMAGE_MODEL are not set in your environment.");
    console.error("   Copy the exact model id from the list above into your .env.");
    process.exit(1);
  }

  for (const id of wanted) {
    const exists = ids.includes(id);
    console.log(`${exists ? "✅" : "❌"} ${id} ${exists ? "found" : "NOT in the model list"}`);
  }

  const model = process.env.OPENAI_MODEL;
  if (model) {
    try {
      const schema = z.object({ ok: z.boolean(), message: z.string() });
      const res = await client.chat.completions.create({
        model,
        messages: [{ role: "user", content: "Respond with ok=true and a short message." }],
        response_format: zodResponseFormat(schema, "verify"),
      });
      const parsed = schema.parse(JSON.parse(res.choices[0]?.message?.content ?? "{}"));
      console.log(`\n✅ Structured output works with ${model}:`, parsed);
    } catch (err) {
      console.error(`\n❌ Structured output test failed for ${model}:`, (err as Error).message);
      process.exit(1);
    }
  }

  console.log("\nDone. Ensure OPENAI_MODEL and OPENAI_IMAGE_MODEL match verified ids.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
