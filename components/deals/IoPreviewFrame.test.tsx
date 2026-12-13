// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import IoPreviewFrame from "./IoPreviewFrame";

afterEach(() => cleanup());

const DEAL_ID = "deal_12345678";
const PREVIEW = `/api/deals/${DEAL_ID}/preview`;

describe("IoPreviewFrame", () => {
  it("hides Chromium PDF chrome and offers Open PDF in a paper frame", () => {
    const { container } = render(<IoPreviewFrame dealId={DEAL_ID} />);

    const frame = container.firstElementChild as HTMLElement;
    expect(frame.className).toContain("bg-[var(--ts-paper)]");
    expect(frame.className).toContain("border-[var(--ts-hairline-on-paper)]");
    expect(frame).toHaveStyle({ borderRadius: "var(--ts-radius)" });

    expect(
      screen.getByRole("heading", { name: "Insertion Order preview" })
    ).toBeInTheDocument();

    const open = screen.getByRole("link", { name: "Open PDF" });
    expect(open).toHaveAttribute("href", PREVIEW);
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
    expect(open.className).toContain("text-[var(--ts-accent-text)]");

    const iframe = screen.getByTitle("IO preview");
    expect(iframe).toHaveAttribute("src", `${PREVIEW}#toolbar=0&navpanes=0&view=FitH`);
    expect(iframe.className).toContain("bg-[var(--ts-paper)]");
    expect(iframe.className).not.toContain("bg-white");

    expect(container.innerHTML).not.toMatch(/#(?:f2ebe1|1c1915|c17a45|323639)/i);
  });
});
