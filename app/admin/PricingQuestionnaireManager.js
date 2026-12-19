"use client";

import React, { useCallback, useEffect, useState } from "react";
import { adminFetch } from "../lib/apiClient";

// Admin "ფასების კითხვარი": the link to /pricing-form/<token>, how much of
// the questionnaire is filled in, and the answers as JSON
// (app/lib/server/pricingQuestionnaire.js).

const when = (ms) =>
  ms ? new Date(ms).toLocaleString("ka-GE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "—";

export default function PricingQuestionnaireManager() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/pricing-form");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setData(json);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (action, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const res = await adminFetch("/api/admin/pricing-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(data.link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const download = async () => {
    try {
      const res = await adminFetch("/api/admin/pricing-form?export=1");
      if (!res.ok) throw new Error("ჩამოტვირთვა ვერ მოხერხდა");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "TRANSFER_PRICING_ANSWERS.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  };

  if (!data) return <div className="pqm">{error ? <p className="pqm-error">{error}</p> : <p>იტვირთება…</p>}</div>;
  const p = data.progress;

  return (
    <div className="pqm">
      {error && <p className="pqm-error">{error}</p>}

      <section className="pqm-card">
        <h3>შევსების პროგრესი</h3>
        <div className="pqm-bar"><span style={{ width: `${p.percent}%` }} /></div>
        <p className="pqm-big">
          შევსებულია <strong>{p.percent}%</strong> · დარჩა <strong>{p.remaining}%</strong>
        </p>
        <p className="pqm-muted">
          სავალდებულო: {p.requiredDone} / {p.required} · სულ: {p.done} / {p.total}
          {p.unknown > 0 && <> · „არ ვიცი“: {p.unknown}</>} · ბოლო ცვლილება: {when(data.updatedAt)}
        </p>
        <table className="pqm-table">
          <tbody>
            {p.sections.map((s) => {
              const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
              return (
                <tr key={s.id}>
                  <td>{s.title}</td>
                  <td className="pqm-num">{s.done}/{s.total}</td>
                  <td className="pqm-mini"><div className="pqm-bar is-small"><span style={{ width: `${pct}%` }} /></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button type="button" className="admin-btn-ghost" onClick={download}>⬇ პასუხების ჩამოტვირთვა (JSON)</button>
      </section>

      <section className="pqm-card">
        <h3>კითხვარის ბმული</h3>
        <p className="pqm-muted">
          ვისაც ეს ბმული აქვს, შეუძლია უპასუხოს კითხვებს, შესვლის გარეშე. პასუხები ინახება მაშინვე. ბმული მხოლოდ იმას გაუგზავნეთ, ვინც ფასებს ავსებს.
          ახალი ბმულის შექმნისას ძველი აღარ იმუშავებს.
        </p>
        {data.link ? (
          <>
            <div className="pqm-link">
              <input readOnly value={data.link} onFocus={(e) => e.target.select()} />
              <button type="button" className="admin-btn-ghost" onClick={copy}>{copied ? "✓ დაკოპირდა" : "კოპირება"}</button>
              <a className="admin-btn-ghost" href={data.link} target="_blank" rel="noreferrer">გახსნა</a>
            </div>
            <div className="pqm-actions">
              <button type="button" className="admin-btn-ghost" disabled={busy} onClick={() => act("new-link", "შეიქმნას ახალი ბმული? ძველი აღარ იმუშავებს.")}>ახალი ბმული</button>
              <button type="button" className="admin-btn-ghost" disabled={busy} onClick={() => act("disable", "გამოირთოს ბმული? პასუხები შენახული დარჩება.")}>ბმულის გამორთვა</button>
            </div>
          </>
        ) : (
          <button type="button" className="admin-btn-primary" disabled={busy} onClick={() => act("new-link")}>ბმულის შექმნა</button>
        )}
      </section>
    </div>
  );
}
