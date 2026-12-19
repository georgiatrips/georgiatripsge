import { notFound } from "next/navigation";
import { QUESTIONNAIRE, getState, tokenIsValid } from "../../lib/server/pricingQuestionnaire";
import PricingForm from "./PricingForm";
import "../pricing-form.css";

// /pricing-form/<token>: the transfer pricing questionnaire. The link from
// the admin panel ("ფასების კითხვარი") is the only way in; every answer is
// saved as it is given (app/lib/server/pricingQuestionnaire.js).
export const dynamic = "force-dynamic";

export default async function PricingFormPage({ params }) {
  const { token } = await params;
  // A database that cannot be reached shows "not found" too, not an error page.
  const state = await tokenIsValid(token)
    .then((ok) => (ok ? getState() : null))
    .catch((err) => {
      console.error("[pricing-form]", err?.message || err);
      return null;
    });
  if (!state) notFound();
  const { answers } = state;
  return <PricingForm token={token} questionnaire={QUESTIONNAIRE} initialAnswers={answers} />;
}
