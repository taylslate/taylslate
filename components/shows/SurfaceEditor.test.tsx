// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import SurfaceEditor from "./SurfaceEditor";
import { emptySurfaceDraft, type ShowSurfaceDraft } from "@/lib/shows/surfaces";

afterEach(cleanup);

describe("SurfaceEditor", () => {
  it("offers Facebook and the handle and profile fields", () => {
    const onChange = vi.fn();
    render(<SurfaceEditor drafts={[emptySurfaceDraft()]} onChange={onChange} />);
    expect(screen.getByRole("option", { name: "Facebook post" })).toBeInTheDocument();
    expect(screen.getByLabelText("Handle")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("@yourshow")).toBeInTheDocument();
    expect(screen.getByLabelText("Profile link")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("https://")).toBeInTheDocument();
  });

  it("shows a hint when the profile link is not https", () => {
    const drafts: ShowSurfaceDraft[] = [{ ...emptySurfaceDraft(), profile_url: "http://example.com" }];
    render(<SurfaceEditor drafts={drafts} onChange={() => undefined} />);
    expect(screen.getByText("Use a full https link.")).toBeInTheDocument();
  });

  it("writes the handle back through onChange", () => {
    const onChange = vi.fn();
    render(<SurfaceEditor drafts={[emptySurfaceDraft()]} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "@dailybrief" } });
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ handle: "@dailybrief" }),
    ]);
  });
});
