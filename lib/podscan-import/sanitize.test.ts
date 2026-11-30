import { describe, expect, it } from "vitest";
import { sanitizeRow, sanitizeString } from "./sanitize";

const NUL = "\u0000";
const HIGH = "\uD800";
const LOW = "\uDC00";
const EMOJI = "\uD83D\uDE00";

describe("sanitizeRow", () => {
  it("strips nulls and lone surrogates from nested strings, arrays, and keys", () => {
    const row = {
      name: `Show${NUL}Name${HIGH}`,
      [`bad${NUL}key`]: `v${LOW}alue`,
      [`pair${HIGH}key`]: EMOJI,
      items: [
        `ok${NUL}`,
        HIGH,
        LOW,
        `${HIGH}a`,
        `b${LOW}`,
        `${HIGH}${NUL}${LOW}`,
        EMOJI,
        4,
        null,
        true,
        { [`na${NUL}me`]: `a${HIGH}b`, tags: [`x${NUL}`, `${LOW}y`, EMOJI] },
      ],
    };
    expect(sanitizeRow(row)).toEqual({
      name: "ShowName",
      badkey: "value",
      pairkey: EMOJI,
      items: ["ok", "", "", "a", "b", "", EMOJI, 4, null, true, { name: "ab", tags: ["x", "y", EMOJI] }],
    });
    expect(sanitizeString(`${EMOJI}${NUL}`)).toBe(EMOJI);
    expect(sanitizeString(`${LOW}${EMOJI}`)).toBe(EMOJI);
    expect(sanitizeString(`${HIGH}${HIGH}`)).toBe("");
  });

  it("leaves a later key in place when two keys collapse", () => {
    expect(sanitizeRow({ [`a${NUL}`]: 1, a: 2 })).toEqual({ a: 2 });
  });

  it("does not change non-strings or a clean row", () => {
    const date = new Date("2026-11-30T00:00:00.000Z");
    const mark = () => "keep";
    const row = {
      name: "Plain Show",
      count: 0,
      ok: false,
      empty: null,
      missing: undefined,
      mark,
      when: date,
      list: ["a", 2, null, false, EMOJI],
      child: { k: "v", n: 3, flag: true, emoji: EMOJI },
    };
    const clean = sanitizeRow(row);
    expect(clean).toEqual(row);
    expect(clean.when).toBe(date);
    expect(clean.mark).toBe(mark);
    expect(clean.missing).toBeUndefined();
  });

  it("does not mutate the input", () => {
    const nested = { note: `panel${NUL}` };
    const row = { name: `Show${NUL}`, nested, tags: [`News${HIGH}`] };
    const before = {
      name: row.name,
      note: nested.note,
      tag: row.tags[0],
    };
    sanitizeRow(row);
    expect(row.name).toBe(before.name);
    expect(nested.note).toBe(before.note);
    expect(row.tags[0]).toBe(before.tag);
    expect(row.nested).toBe(nested);
  });
});
