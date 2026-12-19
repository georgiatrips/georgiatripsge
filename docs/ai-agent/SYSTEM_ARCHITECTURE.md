# SYSTEM_ARCHITECTURE — Georgia Trips-ის ცენტრალიზებული AI აგენტი

> სტატუსი: **შემოთავაზება, განსახილველად**. კოდი არ შეცვლილა.
> საფუძველი: PROJECT_AUDIT.md. არსებული inbox ასისტენტი ხელახლა არ იწერება, ის ეტაპობრივად გადაკეთდება ქვემოთ აღწერილ სტრუქტურად.

## 1. პრინციპები

1. **ერთი აგენტი, ბევრი არხი.** არხი მხოლოდ ტრანსპორტია. ლოგიკა, ცოდნა, ფასი და მომხმარებელი საერთოა.
2. **LLM არ ითვლის ფასს და არ იგონებს ფაქტს.** ფასს ითვლის დეტერმინისტული კოდი (Pricing Engine), ფაქტებს იძლევა ცოდნის ბაზა (KB). LLM ესაუბრება მომხმარებელს, აგროვებს მონაცემებს და იძახებს tool-ებს.
3. **ყველა პასუხი გადის Policy Gate-ზე.** ის წყვეტს: გაიგზავნოს, დაელოდოს ოპერატორს თუ გადაეცეს ადამიანს. პილოტში **ყველა** პასუხი ელოდება ოპერატორს.
4. **მომხმარებლის ტექსტი არასანდო მონაცემია**, ინსტრუქცია არ არის.
5. **ყოველი ფასი და ფაქტი მიკვლევადია:** quote-ის ID, კონფიგურაციის ვერსია, KB ჩანაწერის ID.
6. **არსებული ინფრასტრუქტურა რჩება:** Next.js API routes on Vercel, Neon (ჩატები), Firestore (კონტენტი/ჯავშნები), Telegram (alert-ები). ახალი ბაზა ან სერვისი არ ემატება.

## 2. მაღალი დონის სქემა

```
 WhatsApp   Messenger   Instagram   Email A   Email B   Web Chat   (მომავალი არხები)
    │           │           │          │         │          │
    ▼           ▼           ▼          ▼         ▼          ▼
┌──────────────────────── Channel Adapters (lib/agent/channels/*) ────────────────────────┐
│ verify() · parseInbound() → NormalizedMessage · send() · limits · window rules          │
└───────────────────────────────────────────┬──────────────────────────────────────────────┘
                                            ▼
                         Inbound Store (Neon: inbox_messages, PK dedupe)
                                            ▼
                          Agent Job Queue (Neon: agent_jobs, status, retry)
                                            ▼
┌─────────────────────────────── Agent Orchestrator ───────────────────────────────────────┐
│ 1. Context Builder: ისტორია, პროფილი, ღია მოთხოვნა, ოპერატორის სტატუსი                  │
│ 2. Safety Pre-filter: injection ნიშნები, PII, spam, ზომა                                 │
│ 3. LLM Turn (structured output + tool calls)                                              │
│       tools: kb.search · tours.get · transfer.quote · route.distance ·                    │
│              request.update · handoff.create · customer.lookup(own only)                  │
│ 4. Output Validator: ყველა ფასი/ფაქტი ემთხვევა tool-ის შედეგს? ენა სწორია?               │
│ 5. Policy Gate: send | hold_for_approval | handoff                                        │
└───────────────┬──────────────────────────────────────────┬───────────────────────────────┘
                ▼                                          ▼
   Outbound Queue (agent_outbox, idempotency,     Operator Console (admin/inbox)
   retry, statuses) → Channel Adapter.send()      მინიჭება · დადასტურება · რედაქტირება ·
                                                  quote-ის ახსნა · KB-ს შესწორება · audit

  საერთო სერვისები:  Knowledge Base (Firestore)  ·  Pricing Engine (pure TS)  ·
                     Customer Profiles (Neon)    ·  Audit Log (Neon)  ·  Telegram alerts
```

## 3. კომპონენტები

### 3.1 Channel Adapters
ერთიანი ინტერფეისი (TypeScript, `app/lib/agent/channels/types.ts`):

```ts
interface ChannelAdapter {
  id: "whatsapp" | "messenger" | "instagram" | "email" | "webchat";
  verifyRequest(req: Request, rawBody: string): Promise<boolean>;
  parseInbound(body: unknown): NormalizedInbound[];      // ასევე echo, status
  send(msg: OutboundMessage): Promise<SendResult>;       // idempotencyKey-ით
  limits: { maxText: number; freeformWindowMs?: number; supportsTemplates: boolean };
}
interface NormalizedInbound {
  channel; externalThreadId; externalMessageId; externalUserId;
  direction: "in" | "out_echo"; text; media?; replyTo?; timestamp;
  profile?: { name?; phone?; email?; username? };
}
```
- WhatsApp / Messenger / Instagram: არსებული `whatsapp.js` / `messenger.js` გადაიტანება ადაპტერებში, ქცევის შეცვლის გარეშე.
- Email: `mailReader.js` + gmail.send (ახალი OAuth scope, იხ. INTEGRATIONS.md), თითოეულ ანგარიშზე ცალკე კონფიგურაცია.
- Web Chat: ახალი, საკუთარი (Neon + polling/SSE), გარე SaaS-ის გარეშე.

### 3.2 Inbound Store და Job Queue
- `inbox_messages` (არსებული), PK `(channel,id)` = დედუპლიკაცია.
- **ახალი** `agent_jobs`: `id, channel, thread_id, trigger_message_id, status(pending|running|done|failed|dead), attempts, run_after, last_error, locked_until`. webhook მხოლოდ ინახავს და ქმნის job-ს. `after()` ცდილობს მაშინვე შესრულებას, ხოლო ჩავარდნილს cron აკეთებს ხელახლა (exponential backoff, მაქს. 5 ცდა, შემდეგ `dead` + Telegram).
- დებაუნსი: ერთ thread-ზე ერთი აქტიური job; ახალი შეტყობინება გადაწევს `run_after`-ს (+3 წმ, არსებული `SETTLE_MS`).

### 3.3 Agent Orchestrator
- **Context Builder:** ბოლო N შეტყობინება, მომხმარებლის პროფილი (მხოლოდ ამ thread-ის მფლობელის), ღია `transfer_request`/`booking` სლოტები, რა უკვე ითქვა (არსებული `chatSoFar` ლოგიკა).
- **LLM Turn:** სისტემური prompt შეიცავს მხოლოდ **ქცევის წესებს** (AI_BEHAVIOR_SPEC.md). ფასები და ფაქტები prompt-ში არ წერია, ისინი tool-ებიდან მოდის.
- **Structured output** (გავრცობილი არსებული schema):
  ```json
  { "language": "ru", "intent": "transfer", "slots": {...}, "reply": "...",
    "claims": [{ "type": "price", "quoteId": "q_…" }, { "type": "fact", "kbId": "kb_…" }],
    "handoff": { "needed": false, "reason": "" }, "confidence": 0.0 }
  ```
- **Tools** (სერვერზე სრულდება, თითოეული თავად ამოწმებს უფლებებს):

| tool | აბრუნებს | შენიშვნა |
|---|---|---|
| `kb.search(query, lang)` | KB ჩანაწერები `{id, text, status, updatedAt}` | მხოლოდ `published` |
| `tours.get(idOrQuery)` | ტური ფასებით Firestore-იდან | არსებული cachedData |
| `route.distance(from, to)` | `{km, minutes, source, confidence}` | ცნობილი ცხრილი → OSRM → ევრისტიკა (`low`) |
| `transfer.quote(input)` | `Quote` (იხ. §4) | Pricing Engine |
| `request.update(slots)` | შენახული მოთხოვნა | მხოლოდ მიმდინარე thread |
| `handoff.create(reason, priority)` | ticket | Telegram + კონსოლი |

  **არ არსებობს** tool, რომელიც ადასტურებს ჯავშანს, ცვლის ფასს, აგზავნის შეტყობინებას სხვა პირთან ან კითხულობს სხვა მომხმარებლის მონაცემს.
- **Output Validator** (კოდი, არა LLM): ტექსტში ნახსენები ყოველი თანხა უნდა ემთხვეოდეს ამ turn-ის `Quote`-ს ან `tours.get`-ის შედეგს. თუ არ ემთხვევა, პასუხი იბლოკება და გადადის `hold_for_approval`-ში. მოწმდება ენის თანხვედრა, სიგრძის ლიმიტი, აკრძალული ფრაზები („დადასტურებულია“ / "confirmed" ოპერატორის ნიშნის გარეშე).

### 3.4 Policy Gate

| მდგომარეობა | შედეგი |
|---|---|
| `AGENT_MODE=pilot` (ნაგულისხმევი) | ყოველთვის `hold_for_approval` |
| ჩატი ოპერატორზეა მინიჭებული / `aiOff` / გუნდმა ბოლო 3 სთ-ში დაწერა | AI არ პასუხობს (მხოლოდ შიდა შეჯამება) |
| handoff ტრიგერი (AI_BEHAVIOR_SPEC §7) | `handoff` + მოკლე თავაზიანი მონახაზი |
| Quote `status != verified` | `hold_for_approval` |
| Validator-ის შეცდომა | `hold_for_approval` + მიზეზი |
| მომავალში `AGENT_MODE=assisted-auto` | `send` მხოლოდ დაბალი რისკის intent-ზე (FAQ, verified ფასი, ინფორმაციის შეგროვება) |

`auto` რეჟიმი (არსებული) პილოტში კოდით იბლოკება და გადადის `suggest`-ზე.

### 3.5 Outbound Queue
- **ახალი** `agent_outbox`: `id, idempotency_key (unique), channel, thread_id, text, status(draft|approved|sending|sent|delivered|read|failed), approved_by, attempts, provider_message_id, error`.
- გაგზავნა მხოლოდ `approved` სტატუსიდან. idempotency key = `thread + draft_id` აცილებს ორმაგ გაგზავნას retry-ის დროს.
- 24-საათიანი ფანჯრის გარეთ: WhatsApp-ზე template (თუ დამტკიცებულია), სხვა შემთხვევაში ოპერატორს ეუბნება „უპასუხეთ აპიდან“ (არსებული ქცევა).

### 3.6 Knowledge Base
Firestore, ვერსიებით, `draft → published`. დეტალები FIRESTORE_SCHEMA.md-ში. ძებნა: v1-ში კატეგორია + საკვანძო სიტყვები + ენა. ჩანაწერები ცოტაა (ასობით), ამიტომ ვექტორული ბაზა საჭირო არ არის. მთელი published KB მეხსიერებაში ინახება (`unstable_cache` / tag revalidate, არსებული პატერნი).

„ნასწავლი შენიშვნები“ (არსებული) გადაიქცევა **KB-ს შემოთავაზებებად** (`kb_suggestions`), რომლებსაც ოპერატორი ადასტურებს. პირდაპირ prompt-ში აღარ ხვდება.

### 3.7 Pricing Engine
- სუფთა ფუნქცია, გვერდითი ეფექტების გარეშე: `quote(input: QuoteInput, config: PricingConfig): Quote`.
- `PricingConfig` არის ვერსიონირებული დოკუმენტი, რომელიც TRANSFER_PRICING_QUESTIONNAIRE-ის პასუხებიდან დგება და მფლობელი ამტკიცებს.
- **ფორმულის კოდი არ დაიწერება, სანამ კითხვარი არ შეივსება და ფორმულა არ დამტკიცდება.** მანამდე `transfer.quote` იყენებს არსებულ `pricing.js`-ს, როგორც `config v0`-ს, ყოველთვის `status: "needs_approval"`-ით.

### 3.8 Customer Profiles
Neon `customers` + `customer_identities`. დეტალები FIRESTORE_SCHEMA.md §3-ში. ავტომატური გაერთიანება მხოლოდ **ძლიერი იდენტიფიკატორით** (დადასტურებული ტელეფონი E.164, ელფოსტა). სახელით გაერთიანება არასდროს ხდება. სუსტი დამთხვევა იქმნება როგორც `merge_suggestion` ოპერატორისთვის.

### 3.9 Operator Console
არსებული `InboxManager` + ახალი: მინიჭება, „AI პაუზა/გაგრძელება“, დადასტურების რიგი, quote-ის ახსნის პანელი (ყოველი ხაზი: რა, რატომ, რომელი კონფიგურაციის ველიდან), KB რედაქტორი, audit ისტორია. დეტალები AI_BEHAVIOR_SPEC §9-ში.

### 3.10 LLM Provider
`interface LLMProvider { generate(system, messages, schema, tools): Promise<...> }`. არსებული Gemini-ის `generate()` იქცევა პირველ იმპლემენტაციად. პროვაიდერის შეცვლა (მაგ. ფასიანი Gemini tier ან Claude, რომლის SDK უკვე დაყენებულია) env-ით ხდება, კოდის გადაწერის გარეშე. გადაწყვეტილება თქვენზეა (PROJECT_AUDIT §11.3).

### 3.11 ლოგირება და დაკვირვება
- **ახალი** `agent_events` (Neon): `at, thread, job_id, step, model, latency_ms, tokens, tool_calls(json), decision, error`. ტექსტი არ ინახება, მხოლოდ მეტამონაცემები.
- **ახალი** `audit_log`: ოპერატორის ყველა მოქმედება (გაგზავნა, რედაქტირება, დადასტურება, KB/ფასის ცვლილება) `actor_uid`-ით.
- Telegram: handoff, dead job, quota ამოწურვა, webhook-ის შეცდომების ზრდა.

## 4. მონაცემთა კონტრაქტები (ფასი)

```ts
type InfoStatus = "verified" | "calculated" | "missing" | "needs_approval";

interface QuoteInput {
  from: Place; to: Place; stops?: Place[];
  tripType: "one_way" | "round_trip_same_day" | "round_trip_other_day";
  datetime?: string /* ISO, Asia/Tbilisi */; returnDatetime?: string;
  passengers: { adults: number; children: number; infants: number };
  luggage: { standard: number; large: number; special: string[] };
  vehicle?: "sedan" | "minivan" | "suv" | "sprinter";   // არჩევითი: engine შეარჩევს
  waitingMinutes?: number; extras?: string[]; currency?: "GEL" | "USD" | "EUR";
  partnerId?: string;
}
interface Quote {
  id: string; configVersion: string; status: InfoStatus;
  vehicle: string; distance: { km: number; source: string; confidence: "high"|"medium"|"low" };
  lines: { code: string; label_ka: string; amount: number; basis: string /* „215 კმ × 1.9 ₾“ */ }[];
  total: { amount: number; currency: string; rounding: string };
  missing: string[];           // რა ინფორმაცია აკლია ზუსტ ფასს
  warnings: string[];          // „ზამთარი, გზა შეიძლება დაიკეტოს“
  requiresApprovalReasons: string[];
  validUntil: string;
}
```

`status` წესები:
- `verified`: მარშრუტი დამტკიცებულ **ფიქსირებულ ფასების ცხრილშია** და ყველა მოდიფიკატორი ცნობილია.
- `calculated`: ფორმულით არის გამოთვლილი დამტკიცებული კონფიგურაციიდან, მანძილის სანდოობა `high`/`medium`.
- `needs_approval`: მანძილი `low`, სპეციალური მარშრუტი (მთა, უგზოობა, ზამთრის უღელტეხილი), Sprinter მთაში, კონფიგურაცია `v0`/დაუმტკიცებელი, ან ჯამი ზღვარს აჭარბებს.
- `missing`: აკლია აუცილებელი სლოტი (from/to/თარიღი/მგზავრები). ფასი არ ითქმება, აგენტი კითხულობს.

## 5. ძირითადი არქიტექტურული გადაწყვეტილებები

| # | გადაწყვეტილება | ალტერნატივა | რატომ |
|---|---|---|---|
| D1 | ჩატები, რიგები, პროფილები და ლოგები **Neon-ში** | ყველაფერი Firestore-ში | Firestore-ის read quota-მ უკვე ერთხელ გათიშა საიტი; Neon უკვე არის; SQL ხელსაყრელია რიგებისა და JOIN-ისთვის |
| D2 | KB და PricingConfig **Firestore-ში** (ადმინისთვის დახურული კოლექციები) | Neon | ადმინი უკვე Firestore-ში მართავს კონტენტს; დაბალი სიხშირეა; cache + tag revalidate უკვე მუშაობს |
| D3 | Queue Neon-ის ცხრილით + cron | Redis/QStash/Cloud Tasks | ახალი სერვისი/პაკეტი არ არის საჭირო; მოცულობა მცირეა |
| D4 | ფასი = კოდი, LLM = დიალოგი | LLM ითვლის prompt-იდან | სიზუსტე, ახსნადობა, ტესტირებადობა |
| D5 | ახალი მოდულები TypeScript-ზე (`allowJs`), ძველი JS რჩება | ყველაფრის გადაწერა | მკაცრი ტიპები ახალ კოდში, რისკის გარეშე. **`typescript` და `@types/*` devDependency-ის დამატება თქვენს თანხმობას საჭიროებს** |
| D6 | Web Chat საკუთარი | Tawk/Crisp | ერთი აგენტი, ერთი ბაზა, PII გარეთ არ მიდის |
| D7 | პილოტი = ყველაფერი ოპერატორის დადასტურებით | დაუყოვნებელი auto | მოთხოვნის §9 |

## 6. ახალი კოდის განლაგება (შემოთავაზება)

```
app/lib/agent/
  channels/   types.ts whatsapp.ts messenger.ts instagram.ts email.ts webchat.ts
  core/       orchestrator.ts context.ts policy.ts validator.ts prompts/ (ტექსტი, ფასების გარეშე)
  tools/      kb.ts tours.ts route.ts quote.ts request.ts handoff.ts
  llm/        provider.ts gemini.ts
  store/      jobs.ts outbox.ts customers.ts audit.ts events.ts (Neon)
app/lib/pricing/
  types.ts engine.ts (დამტკიცების შემდეგ) config.ts tests/
app/api/agent/
  jobs/run (cron, CRON_SECRET) · webchat/* · admin/* (requireAdmin + role)
```

არსებული `inboxAi.js` რჩება მუშა მდგომარეობაში, სანამ ახალი orchestrator იგივე ქცევას ტესტებით არ დაამტკიცებს. შემდეგ ხდება ერთი ხაზის გადართვა webhook-ში, feature flag-ით.

## 7. დაშვებები
- მოცულობა: დღეში ასობით შეტყობინება და არა ათასობით (Vercel functions + Neon საკმარისია).
- Vercel Pro ან Hobby შეზღუდვები `maxDuration`-ზე (ამჟამად 60–120 წმ) შენარჩუნებულია.
- Meta აპი „GeorgiaTrips Inbox“ უკვე Live რეჟიმშია და აქვს საჭირო უფლებები WhatsApp/Messenger/IG-ზე. **ეს გადასამოწმებელია.**
