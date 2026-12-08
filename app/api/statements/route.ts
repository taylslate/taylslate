// GET /api/statements?month=YYYY-MM
// The signed-in buyer's own verified, charged reads. No deal id is accepted.

import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { enforceStatementRead } from "@/lib/security/rate-limit";
import { buildMonthlyStatement, isStatementMonth } from "@/lib/statements/monthly";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const month = new URL(request.url).searchParams.get("month") ?? "";
  if (!isStatementMonth(month)) {
    return NextResponse.json({ error: "Choose a month as YYYY-MM." }, { status: 400 });
  }

  const limited = await enforceStatementRead(user.id);
  if (limited) return limited;

  try {
    const statement = await buildMonthlyStatement({ userId: user.id, month });
    return NextResponse.json({ statement });
  } catch {
    return NextResponse.json({ error: "Could not load this statement." }, { status: 500 });
  }
}
