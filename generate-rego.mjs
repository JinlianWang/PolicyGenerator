// generate-rego.mjs
//
// Usage:
//   npm install openai
//   export OPENAI_API_KEY="your_api_key_here"
//   node generate-rego.mjs "For any user in the data_science job family, allow access to any dataset whose data sensitivity is internal or public and whose intended purpose is modeling."
//
// Notes:
// - This uses the OpenAI Responses API.
// - The API key is read from process.env.OPENAI_API_KEY.
// - The policy narrative is taken from the first command-line argument.

import OpenAI from "openai";

// Create the OpenAI client.
// The official SDK can read OPENAI_API_KEY from the environment automatically.
const client = new OpenAI();

/**
 * Build the prompt sent to the model.
 * We keep the schema and examples inside the prompt so the model has
 * clear guidance about which fields exist and how to map them into Rego.
 */
function buildPrompt(policyNarrative) {
  return `
You are an expert in translating natural-language access control policies into Rego policies.

Convert the given policy description into valid Rego.

Use only these fields:
- input.identity.job_family
- input.identity.line_of_business
- input.dataset.data_sensitivity
- input.dataset.contains_pii
- input.dataset.intended_purpose
- input.context.intent

Field meanings:
- identity.job_family = user's job family
- identity.line_of_business = user's line of business
- dataset.data_sensitivity = dataset sensitivity classification
- dataset.contains_pii = whether dataset contains PII
- dataset.intended_purpose = dataset's approved or intended use
- context.intent = user's current purpose for requesting access

Allowed values per field (use exactly as shown, with underscores):
- identity.job_family:        "data_science", "data_engineering", "finance", "marketing", "risk_management"
- identity.line_of_business:  "retail_banking", "credit_cards", "commercial_banking", "enterprise_risk", "marketing"
- dataset.data_sensitivity:   "public", "internal", "confidential"
- dataset.contains_pii:       true, false
- dataset.intended_purpose:   "modeling", "reporting", "marketing"
- context.intent:             "modeling", "reporting", "marketing"

Rules:
- Output valid Rego only.
- Use "allow" as the final decision rule when the narrative grants/permits access.
- Use "deny"  as the final decision rule when the narrative blocks/denies/refuses access.
- Never use `not { ... }` to invert logic — choose the correct rule name instead.
- Preserve the exact meaning of the policy description.
- Do not invent any fields, values, or logic.
- Use helper rules only when one field allows multiple values and helper rules improve readability.
- Keep the result concise and readable.
- For boolean checks, use explicit comparisons:
  - input.dataset.contains_pii == true
  - input.dataset.contains_pii == false

Examples:

Natural Language:
If a user is in the <job_family> job family and is requesting access for <intent>, then allow access.

Rego:
allow {
   input.identity.job_family == "<job_family>"
   input.context.intent == "<intent>"
}

Natural Language:
For any user in the data_science job family, allow access to any dataset whose data sensitivity is "internal" or "public" and whose intended purpose is "modeling".

Rego:
valid_sensitivity {
   input.dataset.data_sensitivity == "internal"
}

valid_sensitivity {
   input.dataset.data_sensitivity == "public"
}

allow {
   input.identity.job_family == "data_science"
   valid_sensitivity
   input.dataset.intended_purpose == "modeling"
}

Natural Language:
Block access when the user is in the risk_management job family and the dataset contains PII.

Rego:
deny {
   input.identity.job_family == "risk_management"
   input.dataset.contains_pii == true
}

Now translate this policy into Rego:

${policyNarrative}
`.trim();
}

/**
 * Generate Rego from a natural-language policy narrative.
 */
async function generateRego(policyNarrative) {
  const prompt = buildPrompt(policyNarrative);

  const response = await client.responses.create({
    model: "gpt-5.4",
    input: prompt,
  });

  return response.output_text.trim();
}

/**
 * Main entrypoint.
 */
async function main() {
  const policyNarrative = process.argv[2];

  // Basic argument validation
  if (!policyNarrative) {
    console.error('Error: Missing policy narrative.');
    console.error('Usage: node generate-rego.mjs "Your policy narrative here"');
    process.exit(1);
  }

  // Check for API key early so the error is clearer.
  if (!process.env.OPENAI_API_KEY) {
    console.error("Error: OPENAI_API_KEY is not set in the environment.");
    console.error('Example: export OPENAI_API_KEY="your_api_key_here"');
    process.exit(1);
  }

  try {
    const rego = await generateRego(policyNarrative);
    console.log(rego);
  } catch (error) {
    console.error("Failed to generate Rego policy.");

    // Print a readable error message if available.
    if (error?.message) {
      console.error(error.message);
    } else {
      console.error(error);
    }

    process.exit(1);
  }
}

main();
