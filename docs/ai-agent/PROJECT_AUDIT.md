# PROJECT_AUDIT — Georgia Trips რეპოზიტორიის ტექნიკური აუდიტი

> თარიღი: 2026-12-19 · ბრენჩი: `main` · ბოლო commit: `1483fce`
> აუდიტი ჩატარდა კოდის წაკითხვით. Production მონაცემები, Firebase, Vercel და DNS არ შეცვლილა. საიდუმლო მნიშვნელობები არ წაკითხულა და არ არის მოყვანილი, მხოლოდ ცვლადების სახელები.

---

## 0. მოკლე შეჯამება

| საკითხი | რეალური მდგომარეობა |
|---|---|
| Framework | Next.js **16.2.9**, App Router, Turbopack, React 19.2.4 |
| ენა | **JavaScript** (`.js` / `.jsx`), TypeScript არ არის (`jsconfig.json`, არა `tsconfig.json`) |
| მონაცემთა ბაზები | **ორი**: Firestore (საიტის კონტენტი, ჯავშნები, მომხმარებლები) და **Neon Postgres** (inbox, ჩატები, ტოკენები, მეილები, GetTransfer, marketplace) |
| AI | **Google Gemini** REST API (`GEMINI_API_KEY`), free tier, 3 მოდელის fallback. `@anthropic-ai/sdk` დაყენებულია `package.json`-ში, მაგრამ კოდში არსად გამოიყენება |
| არსებული AI აგენტი | **უკვე არსებობს** inbox ასისტენტი (`app/lib/server/inboxAi.js`) WhatsApp, Messenger და Instagram-ისთვის: რეჟიმები off / suggest / auto, ოპერატორის პაუზა, მონახაზები, სწავლა გუნდის პასუხებიდან, მოთხოვნის გადაგზავნა პარტნიორ მენეჯერთან |
| ელფოსტა | ერთი Gmail ანგარიში, **მხოლოდ კითხვა** (`gmail.readonly`) და ქართული შეჯამება. პასუხის გაგზავნა არ არსებობს |
| საიტის Live Chat | **არ არსებობს** |
| ტრანსფერის ფასი | დეტერმინისტული ფორმულა: მანძილის დიაპაზონი × მარკაპი ავტომობილის მიხედვით (`app/lib/transfers/pricing.js`), იმართება ადმინიდან |
| ტესტები | **არცერთი** (unit, e2e, lint კონფიგურაცია არ არის) |
| Deployment | Vercel (`fra1`), Vercel Cron (`seo-health`), GitHub Actions (manager-window ყოველ 20 წუთში, OSM ინდექსი ორშაბათობით) |

**მთავარი დასკვნა:** ცენტრალიზებული აგენტის საფუძველი უკვე დგას: არხების ადაპტერები, webhook-ის ხელმოწერის შემოწმება, დუბლიკატების აცილება, საუბრების ისტორია და ოპერატორის მონახაზის UI. ხელახლა დაწერა არ არის საჭირო. საჭიროა **გადაკეთება ეტაპობრივად**:
1. ფასები და ცოდნა უნდა გამოვიდეს prompt-იდან და გადავიდეს tool-ებში (ფასის ძრავა, ცოდნის ბაზა).
2. `auto` რეჟიმი პილოტის დროს უნდა დაიბლოკოს.
3. ავტომატურად „ნასწავლი“ ფასები უნდა გადავიდეს ოპერატორის დადასტურების რიგში.
4. უნდა დაემატოს მომხმარებლის ერთიანი პროფილი, ოპერატორზე მინიჭება და audit log.
5. უნდა გასწორდეს რამდენიმე უსაფრთხოების ხარვეზი (§9).

---

## 1. საქაღალდეების სტრუქტურა

```
app/
  [locale]/            საჯარო გვერდები 5 ენაზე (ka, en, ru, tr, ar)
    tours/ places/ hotels/ posts/ transfers/[route]/ ...  SEO landing გვერდები
  admin/               ადმინ პანელი (ერთი client page.js, ~2400 ხაზი, + მენეჯერები)
  api/                 სერვერის მარშრუტები (route.js)
  booking/             ჯავშნის სტატუსი / წარმატების გვერდი
  components/          UI კომპონენტები
  lib/
    server/            მხოლოდ სერვერის მოდულები (AI, inbox, Meta, Gmail, auth)
    transfers/         ტრანსფერის ლოკაციები, მანძილები, ფასის ფორმულა
    i18n/              ენები და თარგმანები
  styles/              CSS
proxy.js               Next 16 "proxy" (ყოფილი middleware): rate limit, bot-ების ბლოკი, locale redirect
firestore.rules        Firestore-ის უსაფრთხოების წესები
scripts/               დამხმარე სკრიპტები (OAuth, ფოტოები, OSM ინდექსი)
.github/workflows/     manager-window.yml, transfer-index.yml
```

## 2. კონფიგურაცია

- `next.config.mjs`: სურათების დაშვებული ჰოსტები, cache headers, უსაფრთხოების headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`), redirects. **Content-Security-Policy არ არის.**
- `vercel.json`: რეგიონი `fra1`, Cron `/api/cron/seo-health` 05:00 UTC.
- `firebase.json`: მხოლოდ `firestore.rules`. Firebase Hosting და Functions არ გამოიყენება.
- `proxy.js`: in-memory rate limit თითო IP-ზე და მარშრუტზე, bot-ების ბლოკი, `/` → ენის redirect, tour/place slug-ების შემოწმება. matcher-იდან ამოღებულია webhook-ები და `api/cron/`.
- `.gitignore`: `.env*` და `.vercel` არ არის commit-ში (შემოწმდა `git ls-files`-ით).

## 3. API მარშრუტები

| მარშრუტი | დანიშნულება | დაცვა |
|---|---|---|
| `POST /api/whatsapp/webhook` | WhatsApp Cloud API (coexistence): შეტყობინებები, echo, ისტორია, კონტაქტები | HMAC-SHA256 (`WHATSAPP_APP_SECRET`), timing-safe |
| `GET /api/whatsapp/webhook` | Meta verify | `WHATSAPP_VERIFY_TOKEN` |
| `POST /api/messenger/webhook` | Facebook Page + Instagram DM | იგივე HMAC (იგივე Meta აპი) |
| `/api/admin/inbox` | inbox: წაკითხვა, AI პარამეტრები, ტესტი, ინსტრუქციები, სწავლა, მონახაზის წაშლა, იმპორტი | `requireAdmin` |
| `/api/admin/inbox/media` | მედიის proxy | `requireAdmin` |
| `/api/admin/whatsapp`, `/api/admin/messenger` | შეერთება და გაგზავნა | `requireAdmin` |
| `/api/admin/mail`, `/mail/callback` | Gmail OAuth და დაიჯესტი | `requireAdmin` + OAuth state |
| `/api/admin/gettransfer`, `/api/gettransfer/sync` | GetTransfer Chrome extension-ის სინქრონი | admin / extension token |
| `/api/admin/marketplace` | GYG/Tripster ტექსტები AI-ით | `requireAdmin` |
| `/api/admin/photo-search`, `/map-link`, `/revalidate` | დამხმარე | `requireAdmin` |
| `POST /api/bookings/create` | ჯავშნის მოთხოვნა (Firestore `bookings`) | rate limit 10/წთ, 60 წმ idempotency (in-memory) |
| `GET /api/bookings/status` | სტატუსი access token-ით | rate limit |
| `GET /api/transfers/route` | OSRM მანძილი/დრო (საჯარო router.project-osrm.org) | rate limit, cache 7 დღე (in-memory) |
| `GET /api/transfers/places` | ადგილის ძებნა (OSM ინდექსი + custom) | rate limit |
| `GET /api/cron/manager-window` | მენეჯერის 24-საათიანი ფანჯარა + AI სწავლა + მეილის სინქრონი | **დაუცველი** (განზრახ, იხ. §9) |
| `GET /api/cron/seo-health` | SEO შემოწმება | `CRON_SECRET` |
| `/api/translate`, `/api/upload`, `/api/google-reviews`, `/api/analytics/track` | დამხმარე | rate limit, ნაწილობრივ auth |
| `/llms.txt`, `/content-index.json` | AI-საძიებოებისთვის brief, slug ინდექსი | საჯარო |

## 4. Firebase

### 4.1 ინიციალიზაცია
- **კლიენტი** (`app/lib/firebase.js`): web config ჩაწერილია კოდში (apiKey, projectId `georgiatripsge`, appId). Firebase-ის web API key საჯარო იდენტიფიკატორია და არა საიდუმლო, ასე რომ ეს ნორმაა. დაცვა მთლიანად Security Rules-ზეა.
- **Admin SDK** (`app/lib/server/adminAuth.js`): `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`. თუ არ არის, მუშაობს REST fallback-ით. `serverStore.js` Admin SDK-ის გარეშე client SDK-ზე გადადის.

### 4.2 Firestore-ის კოლექციები (კოდიდან და rules-იდან)

| კოლექცია | შინაარსი | წაკითხვა | ჩაწერა |
|---|---|---|---|
| `tours` | ტურები (მრავალენოვანი ველები, `priceGroupNum`, `pricePrivateNum`, `privateVehiclePrices{sedan,minivan,jeep,sprinter}`, `startTime`, `active`) | საჯარო | admin |
| `places` | ადგილები | საჯარო | admin |
| `hotels` | სასტუმროები | საჯარო | admin |
| `reviews` | შეფასებები (`approved`) | საჯარო | შეზღუდული create, admin |
| `bookings` | ჯავშნები: `customer{fullName,phone,email,whatsapp,messengerPref,country}`, `trip`, `transfer`, `pricing`, `source`, `notes`, `admin`, `status` | admin | მხოლოდ სერვერი |
| `users` | პროფილები, `isAdmin` | საკუთარი / admin | საკუთარი (`isAdmin` გარდა) |
| `settings/*` | `transfer_pricing`, `transfer_places`, `site_effects`, კუპონები... | **საჯარო** ⚠️ | admin |
| `coupons`, `claimed_coupon_ips` | კუპონები | get საჯარო | admin / შეზღ. |
| `visitor_sessions`, `analytics_events` | ანალიტიკა | admin | **ნებისმიერი** create/update |
| `posts` (+likes, comments, votes) | ბლოგი/საზოგადოება | საჯარო | ავტორი |
| `whatsapp_conversations`, `messenger_conversations`, `whatsapp_contacts`, `whatsapp_config` | **მოძველებული**: inbox გადავიდა Neon-ში, დარჩა ერთჯერადი იმპორტისთვის | admin | — |

### 4.3 Neon Postgres (`DATABASE_URL`), ცხრილები იქმნება პირველ გამოყენებაზე

| ცხრილი | შინაარსი |
|---|---|
| `inbox_conversations` | `(channel,id)` PK, `profile_name`, ბოლო შეტყობინება, `unread`, `ai_off`, `ai_draft`, `ai_handled_at`, `request_forwarded_at`, `request_summary` |
| `inbox_messages` | `(channel,id)` PK, ანუ **დუბლიკატის დაცვა** (`on conflict do nothing`), direction, source (`site`/`ai`/phone echo), text, media, status, error |
| `inbox_contacts` | ტელეფონის წიგნაკის სახელები |
| `inbox_config` | key/jsonb: Meta ტოკენები, AI პარამეტრები, learned notes, usage, locks, admin uid-ების სია, Gmail refresh token |
| `mail_digest` | Gmail-ის შეჯამებები |
| `gt_requests` ... | GetTransfer |
| marketplace ცხრილები | GYG/Tripster |

**რატომ ორი ბაზა:** კოდის კომენტარის მიხედვით, Firestore-ის უფასო გეგმაში დღეში 50k წაკითხვაა. inbox-ის polling ამას საღამოში ხარჯავდა და საიტი იბლოკებოდა. ამიტომ ჩატები გადავიდა Neon-ში. **ეს გადაწყვეტილება ახალმა აგენტმაც უნდა გაითვალისწინოს** (იხ. FIRESTORE_SCHEMA.md).

## 5. ავტორიზაცია და უფლებები

- Firebase Auth (კლიენტი), admin = custom claim `admin` **ან** `users/{uid}.isAdmin == true` **ან** Neon-ის `inbox_config.admins.uids`.
- `requireAdmin(request)`: Bearer ID token → Admin SDK `verifyIdToken` (revocation check-ის გარეშე, polling-ის გამო) → claim / Neon სია / Firestore. პირველი წარმატებისას claim-ს თვითონ ანიჭებს. fallback: Identity Toolkit REST.
- **როლები არ არის**: მხოლოდ admin / არა-admin. ოპერატორი, მფლობელი და მხოლოდ-კითხვის როლები არ არსებობს.
- Audit log (ვინ რა შეცვალა/გაგზავნა) არ არსებობს. `inbox_messages.source` მხოლოდ `site`/`ai`-ს ასხვავებს და არა კონკრეტულ ადმინს.

## 6. არსებული AI და საკომუნიკაციო სისტემა (ხელახლა გამოსაყენებელი)

### 6.1 `inboxAi.js`, არსებული აგენტი
- **ნაკადი:** webhook → `processWebhook` ინახავს Neon-ში → `after()` → 3 წმ ლოდინი (რამდენიმე მოკლე შეტყობინება) → `answerChat`.
- **რეჟიმები:** `off` / `suggest` (მონახაზი ჩატში, ადმინი აგზავნის/ასწორებს) / `auto` (გადის მაშინვე, „AI“ ნიშნით). არხების მიხედვით ჩართვა.
- **ადამიანის კონტროლი:** ჩატზე `aiOff`, 3-საათიანი პაუზა გუნდის ნებისმიერი პასუხის შემდეგ (ტელეფონიდანაც), `claimAiTurn` (ერთი პასუხი ერთ შეტყობინებაზე).
- **ცოდნა:** `siteBrief.js` (იგივე, რაც `/llms.txt`): ტურები, ფასები, ტრანსფერის მარშრუტების ფასები **prompt-ში ტექსტად**. დამატებით: მფლობელის ინსტრუქციები (≤8000), „ნასწავლი“ შენიშვნები (≤12000), გუნდის მსგავსი პასუხები few-shot მაგალითებად.
- **სტრუქტურირებული პასუხი (JSON schema):** `language, reply, handoff, reason, requestReady, requestSummary, tripKind, tripDate`.
- **ბიზნეს-წესები კოდში:** 8-საათიანი წესი ტურებზე (`bookingLeadTime.js`), გამეორების აცილება (similarity > 0.7 → ხელახლა გენერაცია).
- **გადამისამართება:** Telegram შეტყობინება (`sendTelegram`), მზა მოთხოვნა იგზავნება პარტნიორ მენეჯერთან WhatsApp-ზე (`tourRequests.js`, template `tour_request_details`), და მენეჯერის პასუხი უბრუნდება კლიენტს (`relayManagerReply`).
- **გამოყენების აღრიცხვა:** დღიური მთვლელი მოდელების მიხედვით, 429-ის ანალიზი.
- **ადმინის UI** (`InboxManager.js`): ყველა არხის ჩატები, მონახაზის „გაგზავნა / რედაქტირება / წაშლა“, AI-ს ჩართვა-გამორთვა ჩატზე, ტესტის ღილაკი.

### 6.2 არხები
- **WhatsApp** (`whatsapp.js`): Cloud API, coexistence (ტელეფონის აპი რჩება), Embedded Signup, ტოკენი Neon-ში, `sendText`, template-ები, 24-საათიანი ფანჯრის შეცდომების დამუშავება (131047/131026), სტატუსები (`updateMessageStatus`).
- **Messenger / Instagram** (`messenger.js`): Page token, IG Page-ის გავლით, ტექსტის ლიმიტები (2000 / 1000), 24-საათიანი ფანჯარა.
- **Gmail** (`mailReader.js`): ერთი ანგარიში, readonly, Gemini შეჯამება, მნიშვნელობა 1–3, Telegram. „მეილის ტექსტზე არასდროს მოქმედებს“: ეს prompt-injection-ის სწორი მიდგომაა.
- **Telegram**: ოპერატორის შეტყობინებები (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`).

### 6.3 ტრანსფერის ფასის არსებული სისტემა
- `vehicles.js`: `sedan` (3 მგზ / 2 ჩანთა), `minivan` (6/5), `jeep` (4/3), `sprinter` (19/14). ემთხვევა მოთხოვნილ 4 კატეგორიას.
- `pricing.js`: `fare = km × baseRatePerKm × (1 + markup%)`, მარკაპი დამოკიდებულია ავტომობილზე და **მთელი მანძილის** დიაპაზონზე `[0–15, 16–29, 30–49, 50–99, 100–149, 150–299, 300+]`. დამატებით `minFare` და სვანეთის დანამატი (%). ცნობილი ანომალია: დიაპაზონის საზღვარზე გრძელი მგზავრობა შეიძლება უფრო იაფი იყოს (`findFareDrops`).
- `routeCalculator.js`: ~70 ცნობილი მარშრუტის მანძილი, სხვა შემთხვევაში haversine × 1.38. **ბოლო fallback: 120 კმ, თუ ადგილი ვერ მოიძებნა** ⚠️.
- `/api/transfers/route`: OSRM რეალური მანძილი (საჯარო სერვერი, SLA-ს გარეშე).
- ფასები ინახება `settings/transfer_pricing`-ში და იმართება ადმინიდან (`TransferPricingManager.js`).
- **არ ითვალისწინებს:** ორმხრივს, ღამეს, სეზონს, ლოდინს, ბარგს, ცარიელ დაბრუნებას, მძღოლის ღამისთევას, გზის მდგომარეობას, ამინდს, საწვავს, გადასახადებს, პარტნიორის ტარიფებს, ვალუტას.

### 6.4 ჯავშნები
- `POST /api/bookings/create`: ტურის ფასი სერვერზე ითვლება Firestore-იდან. **ტრანსფერის ფასი კლიენტიდან მოდის** (`clientPriced = true`) ⚠️.
- სტატუსები: `pending → confirmed / cancelled / completed`, ადმინის ველები (`confirmedBy`...).
- ჯავშანი **არ არის დაკავშირებული** inbox-ის საუბართან.

## 7. მრავალენოვნება (i18n)
- `app/[locale]/`, `SUPPORTED_LANGUAGES = ka, en, ru, tr, ar`, არაბულისთვის RTL (`getTextDirection`).
- UI ტექსტები: `app/lib/i18n/locales/*.js`. Firestore-ის მრავალენოვანი ველები: `LocalizedInputGroup`.
- `proxy.js`: `/` → `Accept-Language`-ით, ნაგულისხმევი `en`.
- ავტომატური თარგმანი: Google Translate-ის უფასო, არაოფიციალური endpoint (`translate_a/single?client=gtx`). SLA არ აქვს და შეიძლება გაითიშოს.
- AI ენას თავად განსაზღვრავს (`language` ველი JSON-ში). ცალკე დეტექტორი არ არის.

## 8. Environment Variables (მხოლოდ სახელები)

კოდში გამოყენებული: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_MARKETPLACE_MODEL`, `DATABASE_URL`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`, `FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GMAIL_REFRESH_TOKEN`, `GOOGLE_PLACE_ID`, `GOOGLE_PLACES_API_KEY`, `NEXT_PUBLIC_GOOGLE_REVIEW_PLACE_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `CRON_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `UNSPLASH_ACCESS_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_CLARITY_ID`, `KUTKHEEBI_DIR`, `VERCEL_*`, `NODE_ENV`.

Vercel-ზე დამატებით (Neon ინტეგრაცია): `DATABASE_URL_UNPOOLED`, `PG*`, `POSTGRES_*`, `NEON_PROJECT_ID`, `NEON_AUTH_BASE_URL`, `VITE_NEON_AUTH_URL`.

შენიშვნა: ლოკალურ საქაღალდეში არის `.env`, `.env.local`, `.env.vercel`. ისინი git-ში არ არის, მაგრამ შეიცავს production საიდუმლოებს **OneDrive-ის სინქრონიზებულ საქაღალდეში** (იხ. SECURITY_PLAN.md).

## 9. აღმოჩენილი რისკები და ხარვეზები

| # | სიმძიმე | აღწერა | ფაილი |
|---|---|---|---|
| R1 | მაღალი | `auto` რეჟიმი AI პასუხს პირდაპირ უგზავნის რეალურ მომხმარებელს და **ავტომატურად** აგზავნის მოთხოვნას პარტნიორთან. მენეჯერის ფასიც ავტომატურად გადაეცემა კლიენტს. ეს ეწინააღმდეგება მოთხოვნას „დაუდასტურებელი პასუხი არ გაიგზავნოს“ | `inboxAi.js` `answerChat`, `relayManagerReply` |
| R2 | მაღალი | ფასები prompt-შია ტექსტად (`siteBrief`), ანუ LLM-ს შეუძლია „გამოთვალოს“ ან აურიოს. ფასის დადასტურებული წყარო და ახსნა (რის საფუძველზე) არ არსებობს | `siteBrief.js` |
| R3 | მაღალი | „ნასწავლი შენიშვნები“ (ფასები გუნდის ჩატებიდან) ავტომატურად ხვდება prompt-ში, დადასტურების გარეშე. ერთჯერადი ფასდაკლება ან შეცდომა შეიძლება „წესად“ იქცეს | `learnPending` |
| R4 | მაღალი | Firestore `settings/{id}` საჯაროდ იკითხება, ანუ `settings/transfer_pricing`-ის `baseRatePerKm` და `markups` ნებისმიერს შეუძლია წაიკითხოს, თუმცა კოდის კომენტარი ამბობს, რომ „მხოლოდ ადმინი ხედავს“ | `firestore.rules` |
| R5 | საშუალო | ტრანსფერის ჯავშნის ფასი კლიენტიდან მოდის (ხელით შეცვლადია). მონიშნულია `clientPriced`-ით, მაგრამ არ გადამოწმდება | `bookings/create` |
| R6 | საშუალო | მანძილის fallback 120 კმ / ევრისტიკა × 1.38. AI-ს არ უნდა შეეძლოს ფასის თქმა ასეთ მანძილზე დადასტურების გარეშე | `routeCalculator.js` |
| R7 | საშუალო | `/api/cron/manager-window` ღიაა ყველასთვის და იწვევს Gemini-ს გამოძახებებს (სწავლა, მეილი). შეიძლება quota ამოიწუროს | `cron/manager-window` |
| R8 | საშუალო | Rate limit და idempotency in-memory-ა, ანუ Vercel-ის თითო instance-ზე ცალკე. რეალური დაცვა სუსტია | `security.js`, `bookings/create` |
| R9 | საშუალო | Meta და Gmail ტოკენები Neon-ში jsonb-ში ღია ტექსტად ინახება (შიფრაციის გარეშე) | `inbox_config` |
| R10 | საშუალო | Gemini **free tier**: Google-ის პირობებით უფასო tier-ის მონაცემები შეიძლება პროდუქტის გასაუმჯობესებლად გამოიყენონ. პერსონალური მონაცემებისთვის რისკია. დასადასტურებელია მიმდინარე პირობებში | `inboxAi.js` |
| R11 | საშუალო | გამავალ შეტყობინებებს retry/queue არ აქვს. შეცდომა `after()`-ში მხოლოდ ილოგება, idempotency key არ არის | `sendText` |
| R12 | დაბალი | `visitor_sessions` / `analytics_events` create/update ნებისმიერისთვის, ანუ spam-ის რისკი | `firestore.rules` |
| R13 | დაბალი | CSP არ არის | `next.config.mjs` |
| R14 | დაბალი | ტესტები არ არის, TypeScript არ არის | — |
| R15 | დაბალი | `@anthropic-ai/sdk` დაყენებულია, მაგრამ არ გამოიყენება | `package.json` |
| R16 | ინფო | პარტნიორის ნომერი ნაგულისხმევად კოდშია (`tourRequests.js` `DEFAULTS.phone`) | `tourRequests.js` |

## 10. რა გამოვიყენოთ ხელახლა

| კომპონენტი | როგორ |
|---|---|
| `inboxStore.js` (Neon) | საუბრებისა და შეტყობინებების საცავად რჩება. დაემატება ველები და ცხრილები (მინიჭება, სტატუსი, customer_id) |
| `whatsapp.js`, `messenger.js` | იქცევა „Channel Adapter“-ებად ერთიანი ინტერფეისით (`parseInbound`, `send`, `limits`) |
| `verifySignature` | ყველა Meta webhook-ისთვის |
| `claimAiTurn`, `claimLock` | კონკურენტული დამუშავების დაცვა |
| `generate()` (Gemini + fallback + usage) | გადაიქცევა `LLMProvider` ინტერფეისად (Gemini დღეს, Claude/სხვა მომავალში) |
| `InboxManager.js` | ოპერატორის კონსოლის საფუძველი |
| `pricing.js` + `routeCalculator.js` + OSRM | მანძილის მოდული და არსებული ფორმულა, როგორც „v0“ ფასის კონფიგურაცია, სანამ ახალი არ დამტკიცდება |
| `bookingLeadTime.js` | ბიზნეს-წესი კოდში (სწორი პატერნი) |
| `tourRequests.js` | პარტნიორთან გადაგზავნა, როგორც „partner handoff“ tool |
| `mailReader.js` | ელფოსტის ადაპტერის საფუძველი (დაემატება send და მეორე ანგარიში) |
| `sendTelegram` | ოპერატორის შეტყობინებები |
| `siteBrief.js` | რჩება `/llms.txt`-სთვის. აგენტისთვის ჩაანაცვლებს KB tool |

## 11. გაურკვეველი საკითხები (საჭიროებს თქვენს პასუხს)

1. ამჟამად production-ში AI რომელ რეჟიმშია (`off`/`suggest`/`auto`)? Production ბაზა არ წამიკითხავს.
2. მეორე ელფოსტის ანგარიში რომელია და რა პლატფორმაზე (Gmail, Google Workspace, სხვა)?
3. Gemini რჩება მთავარ მოდელად თუ გადავდივართ ფასიან პროვაიდერზე? ფასიანი tier პერსონალური მონაცემებისთვის რეკომენდებულია.
4. არსებული ფორმულის მარკაპები (`DEFAULT_TRANSFER_PRICING`) ოფიციალურად დამტკიცებულია თუ დროებითია?
5. Firestore-ის გეგმა (Spark/Blaze)? ეს წყვეტს, სად შევინახოთ მაღალი სიხშირის მონაცემები.
6. რამდენი ოპერატორი იმუშავებს და ვის რა უფლება ექნება?
