# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the Tool

```bash
# Install dependencies
npm install

# Set OpenAI API key
export OPENAI_API_KEY="your_api_key_here"

# Generate Rego from a natural-language policy
node generate-rego.mjs "Your policy narrative here"
```

## Architecture

This is a single-file Node.js CLI (`generate-rego.mjs`) that uses the OpenAI Responses API to translate natural-language access control policies into Rego (OPA policy language).

**Flow:** CLI arg → `buildPrompt()` → OpenAI `responses.create()` → print Rego to stdout

The prompt in `buildPrompt()` is the core of the tool — it constrains the model to a fixed 6-field schema and uses few-shot examples to guide output format. The schema fields are:
- `input.identity.job_family`, `input.identity.line_of_business`
- `input.dataset.data_sensitivity`, `input.dataset.contains_pii`, `input.dataset.intended_purpose`
- `input.context.intent`

The model used is `gpt-5.4` via `client.responses.create()` (OpenAI Responses API, not Chat Completions).

## Key Constraints

- Output must use `allow` as the final Rego decision rule
- Helper rules are only generated when a field allows multiple values
- Boolean fields use explicit comparisons (`== true` / `== false`)
- Single-pass generation — no validation or second-pass verification
