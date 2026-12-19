# INTEGRATIONS — საკომუნიკაციო პლატფორმები

> დაშვება: **არცერთი წვდომა არ ითვლება გარანტირებულად.** ყოველ ეტაპზე პირველი ნაბიჯია ანგარიშის, უფლებების და ტოკენის შემოწმება ადმინის „Connection status“ პანელიდან (არსებული `getConnectionStatus`).
> Meta, Google და სხვა პროვაიდერების ლიმიტები და პოლიტიკა ხშირად იცვლება. ციფრები ქვემოთ საორიენტაციოა და იმპლემენტაციამდე ოფიციალურ დოკუმენტაციაში უნდა გადამოწმდეს.

## 0. საერთო მოთხოვნები ყველა არხზე

| მოთხოვნა | იმპლემენტაცია |
|---|---|
| Webhook-ის ავთენტურობა | პროვაიდერის ხელმოწერა (HMAC) ან OAuth push token. ხელმოუწერელი მოთხოვნა → 401 |
| დუბლიკატები | `(channel, external_message_id)` unique (არსებული PK). echo-ები და retry-ები იგნორირდება |
| სწრაფი პასუხი webhook-ზე | ჯერ შენახვა, მერე 200. დამუშავება `after()` + `agent_jobs` |
| Retry შემომავალზე | შენახვის შეცდომისას 500, პროვაიდერი თავად იმეორებს (არსებული) |
| Retry გამავალზე | `agent_outbox` + exponential backoff (1m, 5m, 20m, 1h, 3h), შემდეგ `failed` + Telegram |
| სტატუსები | sent → delivered → read / failed, webhook status event-ებით |
| ფანჯრის წესები | არხის ადაპტერი თავად ამოწმებს, შეიძლება თუ არა free-form გაგზავნა |
| ლოგირება | `agent_events` (მეტამონაცემები), შეცდომები Telegram-ზე ზღვრის მიხედვით |

---

## 1. WhatsApp Business (Cloud API, coexistence), **უკვე მიერთებულია**

- **სტატუსი:** მუშაობს. Embedded Signup, ტოკენი Neon-ში, webhook `/api/whatsapp/webhook`, ფიჩერები: messages, smb_message_echoes, history, smb_app_state_sync.
- **უფლებები (Meta app):** `whatsapp_business_messaging`, `whatsapp_business_management`; Business Verification; ნომერი coexistence-ში.
- **შეზღუდვები:**
  - Free-form მხოლოდ **24 საათის** განმავლობაში მომხმარებლის ბოლო შეტყობინებიდან. სხვა შემთხვევაში მხოლოდ დამტკიცებული template (UTILITY/MARKETING, ფასიანი).
  - ტექსტი ≤ 4096 სიმბოლო.
  - მესიჯინგის tier და ხარისხის რეიტინგი: დაბლოკვები ან რეპორტები ამცირებს ლიმიტს. AI-მ spam-ის შთაბეჭდილება არ უნდა შექმნას.
  - Coexistence: ტელეფონიდან გაგზავნილი პასუხები echo-დ მოდის. აგენტი მათ ადამიანის პასუხად ცნობს (არსებული 3-საათიანი პაუზა).
- **დასამატებელი:**
  1. გამავალი რიგი და idempotency.
  2. template-ების კატალოგი AI-ის შეთავაზებებისთვის 24 სთ-ის შემდეგ (მაგ. `quote_ready`), მხოლოდ ოპერატორის ღილაკით.
  3. ტოკენის ვადის მონიტორინგი (`tokenExpiresAt`) და alert ვადის გასვლამდე.
- **ეტაპები:** (a) ადაპტერად გადატანა ქცევის შეცვლის გარეშე → (b) outbox → (c) template-ები.

## 2. Facebook Messenger, **უკვე მიერთებულია**

- **სტატუსი:** Page token Neon-ში, webhook `/api/messenger/webhook` (object `page`), ხელმოწერა იგივე App Secret-ით.
- **უფლებები:** `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement` (App Review). Page-ის ადმინის წვდომა.
- **შეზღუდვები:** 24-საათიანი სტანდარტული ფანჯარა. მის შემდეგ მხოლოდ შეზღუდული message tags (მაგ. `HUMAN_AGENT` 7 დღე, თუ დამტკიცებულია). ტექსტი ≤ 2000. სარეკლამო შინაარსი ფანჯრის გარეთ აკრძალულია.
- **დასამატებელი:** `HUMAN_AGENT` tag-ის მოთხოვნა App Review-ში, რათა ოპერატორმა 24 სთ-ის შემდეგაც შეძლოს პასუხი (მხოლოდ ადამიანის მიერ!). handover protocol საჭირო არ არის, რადგან ერთი აპია.

## 3. Instagram Direct, **უკვე მიერთებულია (Page-ის გავლით)**

- **სტატუსი:** IG Professional ანგარიში დაკავშირებულია Page-თან, მოდის იმავე webhook-ზე (object `instagram`).
- **უფლებები:** `instagram_basic`, `instagram_manage_messages` (+ Page permissions). „Allow access to messages“ IG აპის პარამეტრებში.
- **შეზღუდვები:** 24-საათიანი ფანჯარა, ტექსტი ≤ 1000, story reply / mention-ები განსხვავებული event-ებია. მედია მხოლოდ ბმულით.
- **გასათვალისწინებელი:** Meta-ს აქვს ალტერნატიული „Instagram API with Instagram Login“ (Page-ის გარეშე). ამჟამინდელი გზა მუშაობს, ცვლილება საჭირო არ არის.

## 4. ელფოსტა (ორი ანგარიში)

- **ამჟამად:** ერთი Gmail (`gmail.readonly`), refresh token Neon-ში ან `GMAIL_REFRESH_TOKEN`-ში, sync ყოველ 20 წთ-ში, შეჯამება.
- **საჭირო:**
  1. **მეორე ანგარიში**: რომელია? (PROJECT_AUDIT §11.2). თითო ანგარიშზე ცალკე ჩანაწერი (`mail_accounts`: id, address, provider, token_ref, mode).
  2. **გაგზავნა:** scope `gmail.send` (ან `gmail.modify` thread-ის ლეიბლებისთვის). `gmail.readonly` და `gmail.modify` Google-ის **restricted** scope-ებია: საჯარო აპს სჭირდება OAuth verification და შესაძლოა უსაფრთხოების შეფასება. ალტერნატივა: OAuth აპი დარჩეს „Internal“ (თუ Workspace-ია) ან „Testing“ რეჟიმში მხოლოდ საკუთარი ანგარიშებისთვის. **ყურადღება:** Testing რეჟიმში refresh token, როგორც წესი, **7 დღეში** იწურება. გადასამოწმებელია, რომელ რეჟიმშია ამჟამინდელი აპი.
  3. **Push vs polling:** Gmail `users.watch` + Pub/Sub რეალურ დროსთან ახლოს მუშაობს, მაგრამ Google Cloud Pub/Sub-ის კონფიგურაციას მოითხოვს. v1-ში რჩება polling (ყოველ 5–20 წთ-ში).
  4. **thread-ის მიბმა:** `threadId` → `conversation`. პასუხი იგზავნება `In-Reply-To` / `References` header-ებით.
  5. **შეზღუდვები:** Gmail-ის დღიური გაგზავნის ლიმიტი (Gmail და Workspace განსხვავდება); HTML/ხელმოწერა; ციტირებული ისტორიის მოჭრა LLM-მდე; დანართებს AI არ ხსნის.
  6. **უსაფრთხოება:** მეილის ტექსტი მხოლოდ მონაცემია (არსებული წესი). SPF/DKIM/DMARC შედეგი ჩანს ოპერატორისთვის. ბმულებზე AI არ გადადის.

## 5. ვებგვერდის Live Chat, **ახალი**

- **არქიტექტურა:** client widget (`app/components/chat/`), ენა გვერდის `locale`-იდან; API `POST /api/agent/webchat/messages`, `GET /api/agent/webchat/poll?since=` (ან SSE). ყველაფერი Neon-ში, `channel = "webchat"`.
- **იდენტობა:** ანონიმური სესია: სერვერი გასცემს ხელმოწერილ (HMAC) `chat_session` token-ს httpOnly cookie-ში. ტელეფონს ან ელფოსტას მომხმარებელი თავად მიუთითებს. **დადასტურების გარეშე პროფილს არ ვაერთიანებთ** (OTP მომავალში).
- **ბოტებისგან დაცვა:** rate limit სესიაზე და IP-ზე (Neon-ის მთვლელით), შეტყობინების ზომა ≤ 2000. სურვილისამებრ Cloudflare Turnstile (დომენი Cloudflare-ზეა). Turnstile-ის ჩართვა ცალკე თანხმობაა.
- **ოფლაინ:** თუ ოპერატორი არ არის და პილოტ რეჟიმია, მომხმარებელი ხედავს: „შეტყობინება მიღებულია, გუნდი მალე გიპასუხებთ“. შეუძლია დატოვოს WhatsApp/ელფოსტა.
- **Privacy:** cookie banner-ის არსებული `CookieConsent`; ჩატის cookie ფუნქციონალურია; privacy policy-ს განახლება.

## 6. ოპერატორის შეტყობინებები: Telegram, **არსებობს**
- რჩება alert-ებისთვის (handoff, failed, ახალი მოთხოვნა). შეტყობინებაში მინიმალური PII (სახელი და არხი, ტელეფონი არა). სრული ინფორმაცია ადმინ პანელშია.

## 7. პარტნიორი მენეჯერი (WhatsApp), **არსებობს**
- `tourRequests.js`: მოთხოვნის გაგზავნა მენეჯერთან და პასუხის დაბრუნება. პილოტში: გადაგზავნა და კლიენტისთვის პასუხი **მხოლოდ ოპერატორის დადასტურებით**.

## 8. გაფართოებადობა (მომავალი არხები)

ახალი არხის დასამატებლად საკმარისია `ChannelAdapter`-ის იმპლემენტაცია და webhook route. აგენტის ბირთვი არ იცვლება. კანდიდატები: Telegram კლიენტის ბოტი (Bot API, webhook secret token), Viber Business, Booking.com/Airbnb messaging (პარტნიორის API-ით), GetTransfer (არსებული extension-ის გავლით), SMS (ფასიანი პროვაიდერი).

## 9. ინტეგრაციის ეტაპები და შემოწმების სია

| ეტაპი | არხი | წინაპირობა | შემოწმება (Definition of Done) |
|---|---|---|---|
| I-1 | WA/Messenger/IG → ადაპტერები | ტესტები არსებულ ქცევაზე | ერთი და იგივე webhook payload იძლევა ერთსა და იმავე DB ჩანაწერებს (snapshot ტესტები) |
| I-2 | outbox + retry | `agent_outbox` | ხელოვნური 500 Meta-დან → 3 ცდა → წარმატება, ორმაგი გაგზავნის გარეშე |
| I-3 | Email A (გაგზავნა) | `gmail.send` scope, OAuth რეჟიმის შემოწმება | სატესტო ანგარიშზე პასუხი იმავე thread-ში |
| I-4 | Email B | ანგარიშის დასახელება და წვდომა | ორი ანგარიში ერთ კონსოლში, არეულობის გარეშე |
| I-5 | Web Chat | UI-ს დიზაინის თანხმობა | 5 ენა + RTL, rate limit, ოფლაინ რეჟიმი |
| I-6 | WA template-ები | Meta-ს დამტკიცება | 24 სთ-ის შემდეგ ოპერატორის ღილაკით |

## 10. რა უნდა მოგვაწოდოთ (არა საიდუმლოები, არამედ ინფორმაცია და მოქმედებები)

- Meta Business Manager-ში აპის რეჟიმი (Live/Development) და დამტკიცებული permissions-ის სია (სკრინშოტი საკმარისია).
- მეორე ელფოსტის მისამართი და პროვაიდერი.
- Google Cloud OAuth consent screen-ის რეჟიმი (Testing / In production / Internal).
- ვინ შეიძლება იყოს ოპერატორი (Firebase uid-ები), რათა როლები მიენიჭოს.

საიდუმლოები (ტოკენები, გასაღებები) **არასდროს** უნდა გადმოგვცეთ ჩატში. ისინი თავად ჩაწერეთ Vercel Environment Variables-ში ან ადმინ პანელის „Connect“ ღილაკით.
