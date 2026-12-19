import { test } from "node:test";
import assert from "node:assert/strict";
import { mixedScript, polish } from "../polish.ts";
import { greetingWithIntro, languageCode, quickReply, requestReceivedText } from "../quick.ts";

test("polish: brand name, one emoji, no markdown, tidy spaces", () => {
  assert.equal(polish("გსურთ ტური GeorgiaPrips-თან ერთად? ✨🌟"), "გსურთ ტური GeorgiaTrips-თან ერთად? ✨");
  assert.equal(polish("**Price** is here , see [site](https://www.georgiatrips.ge/en)"), "Price is here, see site (https://www.georgiatrips.ge/en)");
  assert.equal(polish("Open https://www.georgiatrips.ge at 10:30"), "Open https://www.georgiatrips.ge at 10:30");
  assert.equal(polish("Georgia Trips 🇬🇪 team 🙏"), "GeorgiaTrips 🇬🇪 team");
});

test("mixed scripts are noticed; Latin names are fine", () => {
  assert.equal(mixedScript("გმადლობთ, спасибо"), true);
  assert.equal(mixedScript("გმადლობთ! მოგვწერეთ WhatsApp-ზე, GeorgiaTrips."), false);
  assert.equal(mixedScript("Спасибо! Напишите нам в WhatsApp."), false);
});

test("fixed inbox texts", () => {
  assert.match(greetingWithIntro(quickReply("Hello 👋")!).reply, /virtual assistant/);
  assert.equal(languageCode("Georgian"), "ka");
  assert.equal(languageCode("ru"), "ru");
  assert.match(requestReceivedText("Russian", true)!, /15 минут/);
  assert.equal(requestReceivedText("German", true), null);
});
