# Agent model keys: secrets scoped to an organization

Status: accepted
Date: 2026-12-14 · Revised: 2026-12-18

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

The model configuration is a special case of one wider idea: an organization
secret. A secret is one use case's provider, base URL, model name and API key.
Chat and title are the first two secrets, and they have the same shape, so they
live in one table keyed by the organization and the use case rather than in
columns bolted onto a single row.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Storage | One `organization_secret` row per organization and use case, primary key `(organization_id, use_case)`. It holds `provider`, `base_url`, `model_name`, `key_ciphertext`, `key_mask`, `updated_by_user_id`, `updated_at`, `last_failure_reason` and `last_failed_at`. `use_case` is `chat` or `title`. | One row per secret means a new use case is a new row, not a wider table. Saving one secret never touches another. The table is still not a general key-value store: every row has the same endpoint fields. |
| Migration | `0024_organization_secret` copies each existing `model_config` row into a `chat` secret, drops `agent_run.model_config_organization_id` and drops `model_config`. | An organization that already brought a chat model keeps it as its chat secret. The old run reference pointed at the single model row; a per-run reference can return when the agent reads organization secrets. |
| Foreign key | `organization_id` references `organization.id` with `on delete cascade`. | A personal organization is also an `organization` row, whose id is the person's id, so every personal organization id is an organization id. Deleting the organization removes its secrets instead of leaving orphan rows. |
| Encryption | `@v2/secrets` seals with AES-256-GCM from `node:crypto`. Each sealed value is `v1:<base64(iv \| tag \| ciphertext)>`. The organization id is the associated data. | The version says which key made the value, so a later key change needs no guess. The associated data makes a ciphertext copied onto another organization's row fail to open. |
| Master key | `MODEL_KEY_KEK` is a 32-byte key in the deployment's environment. `@v2/config` parses it; `@v2/secrets` takes the buffer as an argument and never reads `process.env`. | The kernel stays pure, and the crypto package stays testable with a literal key. The master key never sits in the database, so a database dump alone opens nothing. |
| Who decrypts | The agent service only. It reads the secret through `@v2/db`, opens it, and builds the model. The web app seals on save; it never opens. | A key that crosses the network is a key in a log, a trace or a proxy buffer. The agent already holds the database pool and the `organization_id` of the run. |
| Shape of the write | `organization_secret_write` takes one use case (`chat` or `title`), provider, base URL, model name and the key. An empty key field means "keep the stored key for that use case". | A form that redraws with a mask loses the secret, and a saved mask would overwrite the real key. Vercel and Langfuse both store a mask beside the value for this reason. |
| Shape of the read | `organization_secret_read` returns a `chat` view and a `title` view. Each view has the mask, the provider, the base URL, the model name, a `configured` flag and the last failure. Neither has a field that can hold the key. | A contract with no plaintext field cannot leak one through a route, a log line or a client component. Both sets are read in one call so the settings section renders from one answer. |
| Authority | Both actions are cells of `can()` in `ORGANIZATION_ACTIONS`: an owner or an admin reads and writes, a member does not. The agent holds no seat, so both are false for it. | One policy table decides. The agent reads the sealed secret directly instead of calling a capability, so it needs no seat and gains no authority. |
| Mask | The last four characters, stored at write time as `••••1234`. | Computing a mask from the ciphertext is impossible, and computing it at read time needs the plaintext. The mask is written with the value, so it never drifts from it. |
| Provider | `openai`, `openrouter`, `groq` or `gemini`, for both chat and title. | These are the four clients the agent already builds. A fifth provider is a new branch in one factory, not a new column. |
| Where the types live | `MODEL_PROVIDERS`, `SECRET_USE_CASES`, `ModelProvider` and `SecretUseCase` are declared in `@v2/contracts`. The agent's `PROVIDER_PREFIXES` map is typed as `Record<ModelProvider, string>`, so a provider added to the contract list fails the agent typecheck until the factory names its environment prefix. | The web page, the capability and the database store all name these values, and the kernel may not import an app. Putting them in the agent package would make the other layers depend on an app. The agent keeps the client factory, and the shared list forces it to cover every provider. |
| Settings section | Settings → Organization has a **Secrets** card with two forms, **Chat model** and **Title model**. Each form has a provider select, base URL, model name, key and its own save button. A member sees the configured state and mask for both and no form. | Secrets are a section of their own, not fields bolted onto another settings card. Chat and title are edited independently because they are independent rows. |
| Missing master key | The app boots. A settings save answers "not configured" and the page says so. A run that needs an organization key fails with `model-key-unreadable`. | A deployment without the master key still serves every workspace. It loses only the feature that needs the master key. |
| No test call | A save does not call the provider. A wrong key shows up as a failure in the chat on the first run. | A provider call on save costs a request per keystroke of the form, and a bad key is not a reason to refuse to store it. |
| Precedence | An organization secret for a use case wins. The deployment's `CHAT_AI_PROVIDER`/`CHAT_AI_MODEL` or `TITLE_AI_PROVIDER`/`TITLE_AI_MODEL` is the fallback for an organization without that secret. | A customer who brings a key expects it to be used. A deployment keeps working for everyone else. |
| Credits | Nothing counts credits from these columns. | Usage is a metric in this slice. A ledger is a separate decision. |
| Usage events | `llm_usage_event` is an append-only table with one row per model call, written by the agent after the call. A row records organization, member, conversation, run, message, use case, provider, model, model source, token counts, cached tokens, latency, status and error reason. Indexes on `(organization_id, created_at)` and `(organization_id, provider, model, created_at)`. | A conversation is not tied to one model: users switch providers, a run makes several calls, and an organization can change its secret. Raw immutable events are the source of truth; daily rollups and cost from a pricing table read them later. Token counts are stored, not cost, because prices change and BYOK cost is informational. |

## Threat model

| Threat | Effect | Mitigation |
| --- | --- | --- |
| Database dump or backup read by an attacker | Ciphertext only | AES-256-GCM under a master key that lives in the environment. |
| Master key read by an attacker, database intact | Every stored key opens | The master key is a deployment secret, held with the other secrets. Rotation is the follow-up that closes the exposure window. |
| One tenant's ciphertext moved onto another tenant's row | Row opens as the wrong key | The organization id is the associated data; the tag check fails. |
| A member calls the settings route | No key, no ciphertext | `can()` refuses, and no field in the read view holds a secret. |
| A key reaches a browser bundle, a log line or a trace | Breach | Sealing happens behind the capability; the read view has no secret field; the agent builds the model with a key it never logs; a failure message is cut to 300 characters, and the provider's echo of a key is not a shape we can rule out, so the reason is written only after the key is removed from the string it is matched against. |
| The masked value is posted back over the real key | Silent loss of the key | An empty key field keeps the stored key; a mask never round-trips. |
| A wrong key is stored | A failed run, once | The run fails with `model-unauthorized` or `model-rate-limited` plus the provider's message, and the settings card shows the last failure for that use case. |
| A rotated or deleted master key | Runs fail while the old ciphertext stays | A run fails with `model-key-unreadable`, never in silence, and the card says "the stored key cannot be read; save it again". |
| A person with database access forges an audit trail | Doubt about who changed a key | `updated_by_user_id` and `updated_at` are written on every save, and the mask is written with the value, so a mismatch is visible. |

## Flow

```mermaid
sequenceDiagram
    actor Owner as Owner or admin
    participant Web as Web (Next)
    participant Db as Postgres
    participant Agent

    Owner->>Web: save a secret (chat or title)
    Web->>Web: session + can()
    Web->>Web: seal(key, kek, organizationId)
    Web->>Db: upsert organization_secret (organization_id, use_case)
    Web-->>Owner: { mask }

    Web->>Agent: run starts
    Agent->>Db: read organization_secret for organization + chat
    Agent->>Agent: open(ciphertext, kek, organizationId)
    Agent->>Agent: ChatOpenAI / ChatGroq / ChatOpenRouter / ChatGemini
    Agent->>Db: append one llm_usage_event per model call
```

## Failure modes

| Failure | Handling |
| --- | --- |
| No master key on the deployment | Saves are refused with a clear message; a run that needs an organization key fails with `model-key-unreadable`. The app keeps serving. |
| No secret for the use case | The deployment's model for that use case is used. |
| Provider answers 401 | The run fails with `model-unauthorized`, and `last_failure_reason` and `last_failed_at` are written to the secret row. |
| Provider answers 429 | The run fails with `model-rate-limited`, recorded the same way. |
| Ciphertext will not open | The run fails with `model-key-unreadable`. Nothing falls back to the deployment key in silence. |
| A secret is deleted mid-run | The run already built its model, so it finishes with the key it has; the next run uses the deployment key. |

## Consequences

- An organization can bring one key for chat and a different provider, URL,
  model and key for titles.
- A deployment can keep one shared key and still serve organizations that bring
  their own.
- The plaintext key exists in the agent's memory for the length of one turn and
  nowhere else.
- The web app cannot verify a key. A wrong key costs one failed chat message,
  which is the price of not calling a provider on every save.
- Losing `MODEL_KEY_KEK` loses every stored key. The page says so before the
  first save, and the fix is to save the keys again.
- An organization with no secret for a use case inherits the deployment's model
  for it, so removing a secret is a supported way back to it.

## Deferred

- Master key rotation and a key ring: a second `MODEL_KEY_KEK`, a `v2` seal and
  a re-seal pass. The `v1:` prefix is what makes this possible later.
- Other organization secrets, such as custom environment variables, as more
  use cases in the same table once they share the endpoint shape.
- A test call from the settings card.
- A per-run reference to the organization secret a run used.
- A credits ledger over the run columns.
