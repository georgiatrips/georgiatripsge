# FIRESTORE_SCHEMA — მონაცემთა მოდელი (Firestore + არსებული Neon)

> **მნიშვნელოვანი:** პროექტში უკვე ორი ბაზაა (PROJECT_AUDIT §4). ახალი ბაზა არ ემატება. ქვემოთ თითოეულ ერთეულზე მითითებულია, **სად** ინახება და რატომ.
> - **Firestore:** რასაც ადმინი ხელით მართავს, რაც იშვიათად იცვლება და რასაც საიტი კითხულობს cache-ით (KB, ფასის კონფიგურაცია, ავტომობილები, ფიქსირებული მარშრუტები).
> - **Neon Postgres:** მაღალი სიხშირის და პერსონალური მონაცემები, რომლებსაც მხოლოდ სერვერი ეხება (საუბრები, მომხმარებლები, რიგები, quotes, ლოგები). Firestore-ის read quota-ს პრობლემა უკვე დადასტურებულია.
>
> **არსებული კოლექციები და ცხრილები არ იცვლება და არ იშლება.** ყველაფერი ქვემოთ ჩამოთვლილი ემატება.

---

## 1. Firestore: ახალი კოლექციები

ყველა ახალი კოლექცია **დახურულია კლიენტისთვის** (`allow read, write: if false;`, ან მხოლოდ `isAdmin()`). წვდომა ხდება Admin SDK-ით სერვერიდან. საჯარო გვერდს ფასი სჭირდება? მაშინ სერვერი აწვდის მზა რიცხვს და არა ფორმულას.

### 1.1 `kb_entries/{entryId}`: ცოდნის ბაზა
```ts
{
  category: "company" | "service" | "tour" | "destination" | "vehicle" | "transfer_policy"
          | "seasonal" | "extra_fee" | "cancellation" | "payment" | "booking_rule"
          | "communication_rule" | "faq",
  key: string,                 // სტაბილური, მაგ. "payment.methods"
  title: { ka, en, ru, tr, ar },
  body:  { ka, en?, ru?, tr?, ar? },   // ქართული სავალდებულოა, სხვა არჩევითი (AI თარგმნის)
  tags: string[],
  refs?: { tourId?, placeId?, vehicle? },   // კავშირი არსებულ კოლექციებთან
  status: "draft" | "published" | "archived",
  version: number,
  validFrom?: Timestamp, validTo?: Timestamp,   // სეზონური ინფორმაცია
  source: "owner" | "operator" | "suggestion",
  updatedBy: uid, updatedAt: Timestamp, publishedBy?: uid, publishedAt?: Timestamp
}
```
- ქვეკოლექცია `kb_entries/{id}/versions/{n}`: წინა ვერსიების ასლი (audit/rollback).
- **ფასები აქ არ იწერება** (მხოლოდ ტექსტური წესები). ფასები ინახება `pricing_configs`-ში.

### 1.2 `kb_suggestions/{id}`: AI-ს მიერ შემოთავაზებული ცოდნა
```ts
{ text_ka, proposedCategory, evidence: { channel, conversationId, messageIds[] },
  status: "pending" | "accepted" | "rejected", reviewedBy?, reviewedAt?, createdAt }
```
ცვლის არსებულ ავტომატურ `"ai".learned` ტექსტს. შემოთავაზება KB-ში მხოლოდ ოპერატორის „მიღების“ შემდეგ შედის.

### 1.3 `vehicle_categories/{key}`: ავტომობილები
`key ∈ sedan | minivan | suv | sprinter`. არსებული `vehicles.js`-ის key არის `jeep`: alias `jeep → suv` შენარჩუნდება, რომ არსებული ტურები არ გაფუჭდეს.
```ts
{ key, name: {ka,en,ru,tr,ar}, maxPassengers, recommendedPassengers,
  luggage: { standard, large }, models: string[], features: string[],
  allowedRoadTypes: ("asphalt"|"mountain"|"gravel"|"offroad")[],
  active: boolean, updatedAt, updatedBy }
```

### 1.4 `pricing_configs/{versionId}`: ფასის კონფიგურაცია (ვერსიებით)
TRANSFER_PRICING_QUESTIONNAIRE-ის შევსებული პასუხები (JSON) → ვალიდაცია → აქ.
```ts
{
  version: "2027-01-v1",
  status: "draft" | "approved" | "retired",
  model: "fixed_matrix+cost_plus" | "band_markup" | ...,   // კითხვარის §G-ს პასუხი
  currency: { base: "GEL", display: ["GEL","USD","EUR"], rateSource, rounding },
  general: {...},              // კითხვარის §A
  vehicles: { sedan: {...}, minivan: {...}, suv: {...}, sprinter: {...} },   // §B–E
  seasons: [...], surcharges: [...], roadClasses: [...], zones: [...],
  approval: { autoQuoteMaxGEL, alwaysApproveRoadClasses: [...] },
  questionnaireRef: "docs/…answers.json@<hash>",
  createdBy, createdAt, approvedBy?, approvedAt?
}
```
- წესი: **ერთდროულად ერთი `approved`**. ახალი ვერსიის დამტკიცება წინას `retired`-ად აქცევს (transaction).
- არსებული `settings/transfer_pricing` რჩება საიტის კალკულატორისთვის, სანამ მიგრაცია არ დამტკიცდება.

### 1.5 `fixed_routes/{routeId}`: დამტკიცებული ფიქსირებული ფასები
```ts
{ fromZone, toZone, bidirectional: boolean,
  prices: { sedan?, minivan?, suv?, sprinter? },     // GEL
  includes: string[], excludes: string[], seasonOverrides?: [...],
  pricingConfigVersion, status: "approved" | "draft" }
```
`fromZone`/`toZone` მიუთითებს `pricing_zones/{zoneId}`-ზე (ქალაქი/აეროპორტი/რეგიონი პოლიგონით ან რადიუსით), რათა „ბათუმი, ნებისმიერი სასტუმრო“ ერთ ზონად ჩაითვალოს.

### 1.6 `partners/{partnerId}`: პარტნიორები და სააგენტოები
```ts
{ name, type: "agency"|"hotel"|"carrier", rateType: "discount_pct"|"net_matrix",
  value, contact (ოპერატორისთვის), active }
```

### 1.7 `agent_settings/main`
```ts
{ mode: "off" | "pilot" | "assisted_auto", channels: { whatsapp, messenger, instagram, email_a, email_b, webchat },
  humanPauseMinutes: 180, handoffRules: {...}, ownerInstructions: string, updatedBy, updatedAt }
```
`mode` ნაგულისხმევად `pilot`. `assisted_auto`-ზე გადართვა საჭიროებს მფლობელის როლს (§4).

### 1.8 `staff/{uid}`: როლები
```ts
{ role: "owner" | "operator" | "viewer", name, channels?: [...], active, createdBy, createdAt }
```
არსებული `users.isAdmin` რჩება. `isAdmin` = owner (უკუთავსებადობა).

### 1.9 Firestore Rules (დასამატებელი, ჯერ არ გამოყენებულა)
```
match /kb_entries/{id}            { allow read, write: if isAdmin(); match /versions/{v} { allow read: if isAdmin(); allow write: if false; } }
match /kb_suggestions/{id}        { allow read, update: if isAdmin(); allow create, delete: if false; }
match /pricing_configs/{id}       { allow read: if isAdmin(); allow write: if false; }   // მხოლოდ სერვერი, ვალიდაციით
match /fixed_routes/{id}          { allow read: if isAdmin(); allow write: if false; }
match /pricing_zones/{id}         { allow read: if isAdmin(); allow write: if false; }
match /vehicle_categories/{id}    { allow read: if true; allow write: if isAdmin(); }   // საჯარო აღწერა, ფასის გარეშე
match /partners/{id}              { allow read, write: if isAdmin(); }
match /agent_settings/{id}        { allow read: if isAdmin(); allow write: if false; }
match /staff/{uid}                { allow read: if isAdmin() || request.auth.uid == uid; allow write: if false; }
```
ასევე არსებული ხარვეზის (R4) გამოსწორება: `settings/transfer_pricing` საჯარო წაკითხვიდან უნდა გამოვიდეს. **ეს ცალკე ცვლილებაა**: საიტის კალკულატორი ამჟამად ამ დოკუმენტს კლიენტიდან კითხულობს, ამიტომ ჯერ საჭიროა `toPublicPricing()`-ის სერვერიდან მიწოდება, მერე rules-ის შეცვლა.

---

## 2. Neon Postgres: არსებულის გაფართოება

### 2.1 არსებული ცხრილების ახალი სვეტები (`alter table … add column if not exists`, არსებული პატერნი)
```sql
alter table inbox_conversations add column if not exists customer_id uuid;
alter table inbox_conversations add column if not exists assigned_to text;          -- staff uid
alter table inbox_conversations add column if not exists assigned_at bigint;
alter table inbox_conversations add column if not exists state text default 'open'; -- open|waiting_customer|waiting_operator|closed
alter table inbox_conversations add column if not exists language text;
alter table inbox_conversations add column if not exists intent text;
alter table inbox_messages      add column if not exists sent_by text;              -- staff uid (audit)
```
`channel` დაემატება მნიშვნელობები: `email`, `webchat`.

### 2.2 ახალი ცხრილები
```sql
-- მომხმარებლის ერთიანი პროფილი
create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  display_name text, preferred_language text,
  notes text,                         -- ოპერატორის შენიშვნები
  created_at timestamptz default now(), updated_at timestamptz default now(),
  deleted_at timestamptz              -- GDPR წაშლის მოთხოვნა (soft → hard job)
);
create table if not exists customer_identities (
  channel text not null,              -- whatsapp | messenger | instagram | email | webchat | phone
  external_id text not null,          -- wa: E.164, fb: PSID, ig: IGSID, email: lowercased
  customer_id uuid not null references customers(id),
  verified boolean not null default false,   -- whatsapp ნომერი = true; ხელით მითითებული ტელეფონი = false
  first_seen_at bigint, last_seen_at bigint,
  primary key (channel, external_id)
);
create table if not exists customer_merge_suggestions (
  id uuid primary key default gen_random_uuid(),
  a uuid not null, b uuid not null, reason text, evidence jsonb,
  status text default 'pending', reviewed_by text, reviewed_at timestamptz
);

-- ტრანსფერის / ტურის მოთხოვნა (სლოტები)
create table if not exists trip_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customers(id),
  channel text, conversation_id text,
  kind text,                          -- transfer | tour | hotel | private_trip | group_trip | corporate | other
  slots jsonb not null default '{}',  -- from, to, stops, dates, pax, luggage, vehicle, notes...
  missing text[] default '{}',
  status text default 'collecting',   -- collecting | quoted | sent_to_partner | accepted | booked | lost | cancelled
  booking_id text,                    -- Firestore bookings/{id}
  created_at timestamptz default now(), updated_at timestamptz default now()
);

-- ყოველი გამოთვლილი ფასი (უცვლელი ჩანაწერი)
create table if not exists quotes (
  id text primary key,                -- q_<ulid>
  trip_request_id uuid references trip_requests(id),
  config_version text not null,
  input jsonb not null, result jsonb not null,   -- Quote (SYSTEM_ARCHITECTURE §4)
  status text not null,               -- verified | calculated | needs_approval | missing
  approved_by text, approved_at timestamptz, override_amount numeric, override_reason text,
  created_at timestamptz default now()
);

-- რიგები
create table if not exists agent_jobs (
  id bigserial primary key, channel text, conversation_id text, trigger_message_id text,
  status text default 'pending', attempts int default 0, run_after bigint, locked_until bigint,
  last_error text, created_at timestamptz default now(),
  unique (channel, trigger_message_id)
);
create table if not exists agent_outbox (
  id text primary key, idempotency_key text unique not null,
  channel text, conversation_id text, text text, template jsonb,
  status text default 'draft',        -- draft | approved | sending | sent | delivered | read | failed | discarded
  created_by text,                    -- 'ai' ან staff uid
  approved_by text, edited boolean default false, original_text text,
  quote_ids text[], kb_ids text[],
  attempts int default 0, provider_message_id text, error text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);

-- ლოგები
create table if not exists agent_events (
  id bigserial primary key, at timestamptz default now(), conversation_id text, job_id bigint,
  step text, model text, latency_ms int, tokens_in int, tokens_out int,
  tool_calls jsonb, decision text, error text
);
create table if not exists audit_log (
  id bigserial primary key, at timestamptz default now(), actor text not null,
  action text not null, target text, before jsonb, after jsonb, ip text
);

-- rate limit (გაზიარებული ყველა instance-ზე)
create table if not exists rate_counters (
  key text primary key, count int not null, reset_at bigint not null
);
```

### 2.3 ინდექსები
`trip_requests(customer_id)`, `trip_requests(status, updated_at desc)`, `quotes(trip_request_id)`, `agent_outbox(status, created_at)`, `agent_jobs(status, run_after)`, `inbox_conversations(assigned_to, state)`, `audit_log(at desc)`.

---

## 3. ურთიერთკავშირები

```
customers 1──* customer_identities (channel, external_id)
customers 1──* trip_requests 1──* quotes ──> pricing_configs (Firestore, version)
inbox_conversations (channel,id) ──> customers (customer_id)
inbox_conversations 1──* inbox_messages
inbox_conversations 1──* agent_outbox ──> quotes[], kb_entries[] (Firestore ids)
trip_requests ──> bookings/{id} (Firestore, არსებული)
kb_suggestions ──evidence──> inbox_messages
staff (Firestore) ──> inbox_conversations.assigned_to, agent_outbox.approved_by, audit_log.actor
```

### 3.1 იდენტობის დაკავშირების წესები
1. ახალი შეტყობინება: ვეძებთ `customer_identities(channel, external_id)`-ში. თუ არ არის, ვქმნით ახალ `customer`-ს.
2. **ავტომატური მიბმა მხოლოდ თუ:**
   - WhatsApp ნომერი (E.164) = ჯავშანში მითითებული ტელეფონი, და ჯავშანი WhatsApp-ით დადასტურდა; ან
   - email thread = ჯავშნის email და ორივე ერთი ანგარიშიდან მოდის.
3. **არასდროს** ავტომატურად: სახელის, პროფილის ფოტოს, მსგავსი ტექსტის ან ერთი და იმავე თარიღის საფუძველზე.
4. მომხმარებელმა ჩატში თქვა „ეს ჩემი ნომერია +995…“: იქმნება `customer_merge_suggestions` (`verified=false`), ოპერატორი ადასტურებს.
5. გაერთიანება შექცევადია: `audit_log`-ში ინახება `before`.

---

## 4. მონაცემების შენახვის ვადები (შემოთავაზება, დასამტკიცებელი)

| მონაცემი | ვადა |
|---|---|
| შეტყობინებები | 24 თვე ბოლო აქტივობიდან, შემდეგ ანონიმიზაცია |
| `agent_events` | 90 დღე |
| `audit_log` | 5 წელი |
| `quotes` | 5 წელი (ბუღალტერია/დავები) |
| წაშლის მოთხოვნა | 30 დღეში სრული წაშლა/ანონიმიზაცია, ჯავშნის საბუღალტრო ჩანაწერის გარდა |

## 5. მიგრაციის წესები
- ცხრილები იქმნება `create … if not exists`-ით, არსებული `SCHEMA` მასივის პატერნით. Production მონაცემები არ იცვლება.
- Firestore-ის ახალი კოლექციები ცარიელი იწყება. KB-ს პირველადი შევსება ხდება `siteBrief`-იდან და მფლობელის ტექსტებიდან, **როგორც draft**.
- ძველი Firestore inbox კოლექციები (`whatsapp_conversations`…) არ იშლება. წაშლა მხოლოდ ცალკე თანხმობით.
