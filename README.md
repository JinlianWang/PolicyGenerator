# Rego Policy Generator (Natural Language → Rego)

A simple Node.js utility that converts natural-language access control policies into **Rego** (OPA) policies using OpenAI’s GPT models.

This project is designed as a **lightweight starting point** for policy authoring workflows, where users describe access rules in plain English and receive machine-executable Rego in return.

---

## 🚀 Features

* Convert natural-language policy descriptions into valid Rego
* Uses a **well-defined schema** for consistent policy generation
* Supports identity, dataset, and context-based conditions
* Simple CLI interface for quick testing and prototyping
* Built on OpenAI **Responses API**

---

## 📦 Requirements

* Node.js ≥ 18
* OpenAI API key

---

## 🔧 Installation

```bash
git clone <your-repo-url>
cd <your-project-folder>
npm install openai
```

---

## 🔑 Set API Key

Set your OpenAI API key as an environment variable:

```bash
export OPENAI_API_KEY="your_api_key_here"
```

---

## ▶️ Usage

Run the script with a policy narrative:

```bash
node generate-rego.mjs "Allow access for users in the finance job family when the dataset intended purpose is reporting and the user's intent is reporting."
```

---

## 🧠 Supported Schema

The generator only uses the following input fields:

### Identity

* `input.identity.job_family`
* `input.identity.line_of_business`

### Dataset

* `input.dataset.data_sensitivity`
* `input.dataset.contains_pii`
* `input.dataset.intended_purpose`

### Context

* `input.context.intent`

---

## 📘 Field Semantics

| Field                     | Description                               |
| ------------------------- | ----------------------------------------- |
| identity.job_family       | User’s job family                         |
| identity.line_of_business | User’s line of business                   |
| dataset.data_sensitivity  | Dataset sensitivity classification        |
| dataset.contains_pii      | Whether dataset contains PII (true/false) |
| dataset.intended_purpose  | Approved use of dataset                   |
| context.intent            | User’s current access intent              |

---

## 🧾 Example

### Input (Natural Language)

```text
For any user in the data_science job family, allow access to any dataset whose data sensitivity is internal or public and whose intended purpose is modeling.
```

### Output (Rego)

```rego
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
```

---

## ⚙️ How It Works

1. The user provides a natural-language policy.
2. A structured prompt defines:

   * allowed fields
   * mapping rules
   * examples
3. The OpenAI model generates Rego using those constraints.
4. The result is printed to stdout.

---

## ⚠️ Limitations

* No validation step (single-pass generation only)
* Model may produce incorrect logic for complex policies
* No guarantee of semantic correctness (only syntactic guidance)
* Requires careful prompt design for consistency

---

## 🔄 Future Improvements

* Add **validation agent** (second-pass verification)
* Introduce **structured output (JSON schema)** before Rego generation
* Support more operators (AND/OR groups, membership, etc.)
* Add unit tests for generated policies
* Build UI or API service layer

---

## 🧪 Example Enhancements

Possible next step:

* Convert natural language → JSON Logic → Rego
* Add policy linting
* Integrate with OPA for runtime evaluation

---

## 🧪 Evaluation Dataset

The file `policy_rego_eval_dataset.json` contains **100 labeled test cases** for benchmarking the generator's output quality.

Each case includes:
- `id` — test case identifier (TC001–TC100)
- `pattern` — category of policy complexity
- `policy_narrative` — natural-language input
- `expected_rego` — ground-truth Rego output

### Patterns Covered

| Pattern | Description |
|---|---|
| `single-condition` | One field, one value |
| `boolean-field` | `contains_pii` true/false checks |
| `identity-and-context` | job_family + intent |
| `identity-and-dataset` | job_family + data sensitivity |
| `identity-dataset-context-boolean` | 4-field AND conditions |
| `dataset-purpose-and-context` | intended_purpose + intent |
| `or-within-field` | Multiple values on one field using helper rules |
| `mixed-helper-rule` | Multiple fields with OR helpers combined |
| `all-fields` | All 6 schema fields in a single policy |

### Running the Evaluation

```bash
export OPENAI_API_KEY="your_api_key_here"

# Run all 100 cases
node eval.mjs

# Run a specific range (e.g. TC030–TC040)
node eval.mjs 30-40
```

`eval.mjs` runs cases sequentially (to respect rate limits), prints a live `[TCxxx] PASS/FAIL` line per case, then prints a summary. When a range is given, only cases whose TC number falls within it are executed.

The summary includes the range (if specified), total cases executed, number passed, number failed, and pass/fail percentages — both overall and broken down by pattern.

### Comparison Strategy: Semantic Rego Equality

Simple text diffing fails when the model produces semantically identical Rego with different ordering. `eval.mjs` uses a Rego-aware structural comparison instead:

1. **Parse** each Rego string into a rule-map: `{ ruleName → [body, ...] }`
2. **Sort conditions** within each rule body (AND-commutativity — order of conditions doesn't matter)
3. **Sort bodies** per rule name (OR-commutativity — multiple definitions of the same rule are an implicit OR)
4. **Compare** the resulting maps via `JSON.stringify`

This correctly treats `valid_job_family { A } valid_job_family { B }` as equal to `valid_job_family { B } valid_job_family { A }`, and `allow { X \n Y }` as equal to `allow { Y \n X }`, while still rejecting wrong field paths, wrong values, or missing/extra conditions.

---

## 📄 License

MIT (or your preferred license)

---

## 🤝 Contributing

Contributions are welcome. Suggested areas:

* Prompt engineering improvements
* Rego formatting consistency
* Validation frameworks
* Additional policy patterns

---

## 📬 Notes

This project is intended for **prototyping and experimentation**, not production use without validation safeguards.

---
