const Anthropic = require('@anthropic-ai/sdk');

const MODEL = 'claude-haiku-4-5';
const INPUT_PRICE_PER_M  = 1.00;
const OUTPUT_PRICE_PER_M = 5.00;
const MAX_OUTPUT_TOKENS  = 400;

function buildPrompt(artwork) {
  const parts = [
    `Title: ${artwork.title || 'Untitled'}`,
    artwork.artist_name ? `Artist: ${artwork.artist_name}` : null,
    artwork.medium       ? `Medium: ${artwork.medium}`      : null,
    artwork.dimensions   ? `Dimensions: ${artwork.dimensions}` : null,
    artwork.date_created ? `Date: ${artwork.date_created}`  : null,
    artwork.acquisition_method ? `Acquisition: ${artwork.acquisition_method}` : null,
    artwork.donor        ? `Donor: ${artwork.donor}`        : null,
    artwork.current_location ? `Location: ${artwork.current_location}` : null,
  ].filter(Boolean).join('\n');

  return `You are a curator at Saint Martin's Abbey writing catalogue descriptions for the abbey's art collection. Write a concise, evocative description (2–4 sentences) for the following artwork. Focus on the work itself, its visual qualities, and its relationship to the monastic community. Do not begin with the title. Write in the present tense.

${parts}`;
}

async function countTokens(artwork) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const messages = [{ role: 'user', content: buildPrompt(artwork) }];

  const result = await client.messages.countTokens({ model: MODEL, messages });
  const inputTokens = result.input_tokens;
  const estimatedCost = ((inputTokens / 1_000_000) * INPUT_PRICE_PER_M)
                      + ((MAX_OUTPUT_TOKENS / 1_000_000) * OUTPUT_PRICE_PER_M);

  return {
    input_tokens:      inputTokens,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    estimated_cost_usd: estimatedCost,
    model: MODEL,
  };
}

async function generateDescription(artwork) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const response = await client.messages.create({
    model:      MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    messages:   [{ role: 'user', content: buildPrompt(artwork) }],
  });

  const description  = response.content[0].text.trim();
  const inputTokens  = response.usage.input_tokens;
  const outputTokens = response.usage.output_tokens;
  const actualCost   = ((inputTokens  / 1_000_000) * INPUT_PRICE_PER_M)
                     + ((outputTokens / 1_000_000) * OUTPUT_PRICE_PER_M);

  return { description, input_tokens: inputTokens, output_tokens: outputTokens, actual_cost_usd: actualCost };
}

module.exports = { countTokens, generateDescription };
