# Agent model keys: a sealed row per organization

Status: accepted
Date: 2026-12-14

## Context

The agent's model is configuration today: provider credentials (`OPENAI_*`,
`OPENROUTER_*`, `GROQ_*`, `GEMINI_*`, each a key and URL) and the selected
`CHAT_AI_PROVIDER` and `CHAT_AI_MODEL`, read once per process by
`modelFromEnvironment` (`apps/agent/src/agent/model.ts`). One deployment,
one key. Every person in every organization shares it, and a customer with
their own provider contract cannot use it.

An organization has to bring its own key. That turns a deployment secret into
tenant data, and tenant data of this kind is different from every other row we
store: a read of it is a credential, a copy of it is a bill someone else pays,
and a leak of it is a breach with a provider's bill attached. So the record
answers four questions before any code is written.

1. What is stored, and where does the key that protects it live?
2. Which process decrypts, and which process never sees plaintext?
3. What does the browser show?
4. What happens when the key is wrong, missing or unreadable?

The organization is the tenancy scope. A shared organization's id is the organization's
id and a personal organization's id is the person's, so one table keyed by
`organization_id` serves both.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Storage | One `model_config` row per organization, primary key `organization_id`. It holds `provider`, `base_url`, `model_name`, `key_ciphertext`, `key_mask`, `updated_by_user_id`, `updated_at`, `last_failure_reason` and `last_failed_at`. | The whole model configuration is one fact, so one row owns it. Custom environment variables may join it later in their own table; this row does not become a general key-value store. A custom environment variable seen through the merged view would otherwise look like a field the settings card can edit. |
| Foreign key | `organization_id` references `organization.id` with `on delete cascade`. | A personal organization is also an `organization` row, whose id is the person's id, so every personal organization id is an organization id. Deleting the organization removes its configuration instead of leaving an orphan row. |
| Encryption | `@v2/secrets` seals with AES-256-GCM from `node:crypto`. Each sealed value is `v1:<base64(iv \| tag \| ciphertext)>`. The organization id is the associated data. | The version says which key made the value, so a later key change needs no guess. The associated data makes a ciphertext copied onto another organization's row fail to open. |
| Master key | `MODEL_KEY_KEK` is a 32-byte key in the deployment's environment. `@v2/config` parses it; `@v2/secrets` takes the buffer as an argument and never reads `process.env`. | The kernel stays pure, and the crypto package stays testable with a literal key. The master key never sits in the database, so a database dump alone opens nothing. |
| Who decrypts | The agent service only. It reads the row through `@v2/db`, opens it, and builds the model. The web app seals on save; it never opens. | A key that crosses the network is a key in a log, a trace or a proxy buffer. The agent already holds the database pool and the `organization_id` of the run. |
| Shape of the write | `organization.modelConfig.write` takes provider, base URL, model name and the key. An empty key field means "keep the stored key". | A form that redraws with a mask loses the secret, and a saved mask would overwrite the real key. Vercel and Langfuse both store a mask beside the value for this reason. |
| Shape of the read | `organization.modelConfig.read` returns the mask, the provider, the base URL, the model name, a `configured` flag and the last failure. It has no field that can hold the key. | A contract with no plaintext field cannot leak one through a route, a log line or a client component. |
| Authority | Both actions are cells of `can()` in `ORGANIZATION_ACTIONS`: an owner or an admin reads and writes, a member does not. The agent holds no seat, so both are false for it. | One policy table decides. The agent reads the sealed row directly instead of calling a capability, so it needs no seat and gains no authority. |
| Mask | The last four characters, stored at write time as `••••1234`. | Computing a mask from the ciphertext is impossible, and computing it at read time needs the plaintext. The mask is written with the value, so it never drifts from it. |
| Provider | `openai` (any OpenAI-compatible endpoint, named by `base_url`) or `groq`. | These are the two clients the agent already builds. A third provider is a new branch in one factory, not a new column. |
| Missing master key | The app boots. A settings save answers "not configured" and the page says so. A run that needs an organization key fails with `model-key-unreadable`. | A deployment without the master key still serves every workspace. It loses only the feature that needs the master key. |
| No test call | A save does not call the provider. A wrong key shows up as a failure in the chat on the first run. | A provider call on save costs a request per keystroke of the form, and a bad key is not a reason to refuse to store it. |
| Precedence | An organization row wins. The deployment's `CHAT_AI_PROVIDER` and `CHAT_AI_MODEL` are the fallback for organizations with no row. | A customer who brings a key expects it to be used. A deployment keeps working for everyone else. |
| Run metrics | `agent_run` gains nullable `model_config_organization_id`, a foreign key to `model_config.organization_id`, written when the run starts. A null reference means the deployment's model. Token counts stay as they are. | The reference answers "which organization's key" per run, and joining the row gives the provider and model name, which is what a cost view needs later. A run that never built a model leaves it null. |
| Credits | Nothing counts credits from these columns. | Usage is a metric in this slice. A ledger is a separate decision. |

## Threat model

| Threat | Effect | Mitigation |
| --- | --- | --- |
| Database dump or backup read by an attacker | Ciphertext only | AES-256-GCM under a master key that lives in the environment. |
| Master key read by an attacker, database intact | Every stored key opens | The master key is a deployment secret, held with the other secrets. Rotation is the follow-up that closes the exposure window. |
| One tenant's ciphertext moved onto another tenant's row | Row opens as the wrong key | The organization id is the associated data; the tag check fails. |
| A member calls the settings route | No key, no ciphertext | `can()` refuses, and no field in the read view holds a secret. |
| A key reaches a browser bundle, a log line or a trace | Breach | Sealing happens behind the capability; the read view has no secret field; the agent builds the model with a key it never logs; a failure message is cut to 300 characters, and the provider's echo of a key is not a shape we can rule out, so the reason is written only after the key is removed from the string it is matched against. |
| The masked value is posted back over the real key | Silent loss of the key | An empty key field keeps the stored key; a mask never round-trips. |
| A wrong key is stored | A failed run, once | The run fails with `model-unauthorized` or `model-rate-limited` plus the provider's message, and the settings card shows the last failure. |
| A rotated or deleted master key | Runs fail while the old ciphertext stays | A run fails with `model-key-unreadable`, never in silence, and the card says "the stored key cannot be read; save it again". |
| A person with database access forges an audit trail | Doubt about who changed a key | `updated_by_user_id` and `updated_at` are written on every save, and the mask is written with the value, so a mismatch is visible. |

## Flow

```text
owner/admin            web (Next)                        agent
    │                     │                                │
    ├─ save the form ─────►│ session + can()                │
    │                     ├─ seal(key, kek, organizationId)         │
    │                     ├─ upsert model_config ──────────►│ Postgres
    │◄──── { mask } ───────┤                                │
    │                     │                                │
    │                     │     run starts                 │
    │                     │◄───────────────────────────────┤
    │                     │                                ├─ read model_config
    │                     │                                ├─ open(ciphertext, kek, organizationId)
    │                     │                                ├─ ChatOpenAI / ChatGroq / ChatOpenRouter
    │                     │                                ├─ record source, provider, name
    │                     │                                │  on agent_run
```

## Failure modes

| Failure | Handling |
| --- | --- |
| No master key on the deployment | Saves are refused with a clear message; a run that needs an organization key fails with `model-key-unreadable`. The app keeps serving. |
| No row for the organization | The deployment's model is used, and the run leaves `model_config_organization_id` null. |
| Provider answers 401 | The run fails with `model-unauthorized`, and `last_failure_reason` and `last_failed_at` are written to the row. |
| Provider answers 429 | The run fails with `model-rate-limited`, recorded the same way. |
| Ciphertext will not open | The run fails with `model-key-unreadable`. Nothing falls back to the deployment key in silence. |
| A run's model config row is deleted mid-run | The run already built its model, so it finishes with the key it has; the next run uses the deployment key. |

## Consequences

- A deployment can keep one shared key and still serve organizations that bring
  their own.
- The plaintext key exists in the agent's memory for the length of one turn and
  nowhere else.
- The web app cannot verify a key. A wrong key costs one failed chat message,
  which is the price of not calling a provider on every save.
- Losing `MODEL_KEY_KEK` loses every stored key. The page says so before the
  first save, and the fix is to save the keys again.
- An organization with no row inherits the deployment's model, so removing a row
  is a supported way back to it.

## Deferred

- Master key rotation and a key ring: a second `MODEL_KEY_KEK`, a `v2` seal and
  a re-seal pass. The `v1:` prefix is what makes this possible later.
- Custom environment variables for the agent, in their own table.
- A test call from the settings card.
- A credits ledger over the new run columns.
