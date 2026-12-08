"use client";

import { useCallback, useEffect, useState } from "react";
import type { MonthlyStatement } from "@/lib/statements/monthly";
import { STATEMENT_FOOTER } from "@/lib/statements/monthly";

const inkText = "text-[var(--ts-ink-on-paper)]";
const mutedText = "text-[var(--ts-ink-muted-on-paper)]";
const panelClass = "border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]";
const radiusClass = "rounded-[var(--ts-radius)]";
const ghostBtnClass =
  "inline-flex items-center gap-2 rounded-[var(--ts-radius)] border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-4 py-2 text-sm font-medium text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-ink-on-paper)]/[0.04] disabled:cursor-not-allowed disabled:opacity-50";

function currentUtcMonth(): string {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${now.getUTCFullYear()}-${month}`;
}

function usd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function chargeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export default function StatementsPage() {
  const [month, setMonth] = useState(currentUtcMonth);
  const [statement, setStatement] = useState<MonthlyStatement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingOptOut, setSavingOptOut] = useState(false);

  const load = useCallback(async (nextMonth: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/statements?month=${encodeURIComponent(nextMonth)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatement(null);
        setError(typeof data.error === "string" ? data.error : "Could not load this statement.");
        return;
      }
      setStatement(data.statement as MonthlyStatement);
    } catch {
      setStatement(null);
      setError("Could not load this statement.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [load, month]);

  async function toggleEmails() {
    if (!statement) return;
    setSavingOptOut(true);
    try {
      const res = await fetch("/api/statements/opt-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop: !statement.emailsStopped }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not update email settings.");
        return;
      }
      setStatement({ ...statement, emailsStopped: data.emailsStopped === true });
    } catch {
      setError("Could not update email settings.");
    } finally {
      setSavingOptOut(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-semibold ${inkText}`}>Statements</h1>
          <p className={`mt-1 text-sm ${mutedText}`}>Months are in UTC.</p>
        </div>
        <label className={`text-sm ${inkText}`}>
          Month
          <input
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
            className={`ml-2 border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-3 py-2 text-sm ${inkText} ${radiusClass}`}
          />
        </label>
      </div>

      {error && (
        <div className={`mb-4 p-4 text-sm ${panelClass} ${radiusClass} text-[var(--ts-accent-text)]`}>{error}</div>
      )}

      {loading && <div className={`p-6 text-sm ${mutedText} ${panelClass} ${radiusClass}`}>Loading statement...</div>}

      {!loading && statement && statement.reads.length === 0 && (
        <div className={`p-6 text-sm ${mutedText} ${panelClass} ${radiusClass}`}>
          No verified reads were charged in this month.
        </div>
      )}

      {!loading && statement && statement.reads.length > 0 && (
        <div className={`overflow-x-auto ${panelClass} ${radiusClass}`}>
          <table className="w-full text-left text-sm">
            <thead className={mutedText}>
              <tr className="border-b border-[var(--ts-hairline-on-paper)]">
                <th className="px-4 py-3 font-medium">Charge date</th>
                <th className="px-4 py-3 font-medium">Show</th>
                <th className="px-4 py-3 font-medium">IO</th>
                <th className="px-4 py-3 font-medium">Ad type</th>
                <th className="px-4 py-3 font-medium">Read</th>
                <th className="px-4 py-3 font-medium">IO rate</th>
                <th className="px-4 py-3 font-medium">Platform fee</th>
                <th className="px-4 py-3 font-medium">Total charged</th>
              </tr>
            </thead>
            <tbody>
              {statement.reads.map((read, index) => (
                <tr key={`${read.dealId}-${read.chargeDate}-${index}`} className="border-b border-[var(--ts-hairline-on-paper)]">
                  <td className={`px-4 py-3 ${inkText}`}>{chargeDate(read.chargeDate)}</td>
                  <td className={`px-4 py-3 ${inkText}`}>{read.showName}</td>
                  <td className={`px-4 py-3 ${inkText}`}>{read.ioNumber}</td>
                  <td className={`px-4 py-3 ${inkText}`}>{read.adTypeLabel}</td>
                  <td className={`px-4 py-3 ${inkText}`}>
                    {read.readLabel ?? ""}
                    {read.verifiedSoFar != null ? ` (${read.verifiedSoFar} verified)` : ""}
                  </td>
                  <td className={`px-4 py-3 ${inkText}`}>{usd(read.ioRateCents)}</td>
                  <td className={`px-4 py-3 ${inkText}`}>{usd(read.platformFeeCents)}</td>
                  <td className={`px-4 py-3 ${inkText}`}>{usd(read.totalChargedCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className={`flex flex-wrap justify-between gap-3 px-4 py-4 text-sm ${inkText}`}>
            <span>{statement.readCount} reads</span>
            <span>Month total {usd(statement.totalChargedCents)}</span>
          </div>
        </div>
      )}

      {!loading && statement && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <p className={`max-w-2xl text-sm ${mutedText}`}>{statement.footer || STATEMENT_FOOTER}</p>
          <button type="button" className={ghostBtnClass} onClick={toggleEmails} disabled={savingOptOut}>
            {statement.emailsStopped ? "Turn them back on" : "Stop these monthly emails"}
          </button>
        </div>
      )}
    </div>
  );
}
