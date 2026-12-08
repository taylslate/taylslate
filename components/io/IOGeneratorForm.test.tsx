// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NO_VERIFIED_OWNER } from "@/lib/deals/package-lines";
import { afterEach, describe, expect, it, vi } from "vitest";
import IOGeneratorForm from "./IOGeneratorForm";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const deal = {
  id: "deal-1",
  show_id: "show-1",
  brand_id: "brand-1",
  exclusivity_days: 90,
  rofr_days: 30,
  competitor_exclusion: [] as string[],
  guaranteed_downloads: 1000,
  placement: "mid-roll",
  is_scripted: false,
  is_personal_experience: true,
  reader_type: "host_read",
  content_type: "evergreen",
  pixel_required: false,
  gross_per_episode: 25,
  net_per_episode: 25,
  gross_cpm: 25,
  cpm_rate: 25,
  price_type: "cpm",
  num_episodes: 1,
  flight_start: "2026-05-01",
};

const show = {
  id: "show-1",
  name: "Harbor",
  platform: "podcast",
};

const brand = {
  id: "brand-1",
  email: "brand@example.test",
  full_name: "Brand",
  company_name: "Northwind",
  role: "brand",
  tier: "free",
  created_at: "",
};

const agent = {
  id: "agent-1",
  email: "host@example.test",
  full_name: "Host",
  company_name: "Harbor",
  role: "agent",
  tier: "free",
  created_at: "",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderForm(flags: { publisherContactHidden?: boolean; advertiserContactHidden?: boolean } = {}) {
  return render(
    <IOGeneratorForm
      deal={deal as never}
      show={show as never}
      brand={brand as never}
      agent={agent as never}
      agency={{ ...brand, id: "agency-1", email: "desk@example.test", company_name: "Left Field", full_name: "Alex" } as never}
      {...flags}
    />
  );
}

describe("IOGeneratorForm delivery", () => {
  it("does not write verified from the client", () => {
    const src = readFileSync(join(__dirname, "IOGeneratorForm.tsx"), "utf8");
    expect(src).not.toContain("Mark as Delivered");
    expect(src).not.toContain("verified: true");
    expect(src).not.toContain("verified: li.verified");
  });

  it("shows a pending line without a mark-delivered button", () => {
    render(
      <IOGeneratorForm
        deal={deal as never}
        show={show as never}
        brand={brand as never}
        agent={agent as never}
        existingIO={{
          id: "io-1",
          io_number: "IO-2026-0004",
          status: "draft",
          advertiser_name: "Northwind",
          publisher_name: "Harbor",
          publisher_contact_name: "Host",
          publisher_contact_email: "host@example.test",
          payment_terms: "Net 30 EOM",
          line_items: [
            {
              id: "line-1",
              format: "podcast",
              post_date: "2026-06-01",
              guaranteed_downloads: 1000,
              show_name: "Harbor",
              placement: "mid-roll",
              is_scripted: false,
              is_personal_experience: true,
              reader_type: "host_read",
              content_type: "evergreen",
              pixel_required: false,
              gross_rate: 25,
              gross_cpm: 25,
              price_type: "cpm",
              net_due: 25,
              verified: false,
              make_good_triggered: false,
            },
          ],
        } as never}
      />
    );
    expect(screen.getByText("Pending")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /mark as delivered/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /save delivery/i })).toBeNull();
  });
});

describe("IOGeneratorForm contact flags", () => {
  it("keeps the email inputs when the flags are absent", () => {
    renderForm();
    expect(screen.getAllByDisplayValue("brand@example.test").length).toBeGreaterThan(0);
    expect(screen.getByDisplayValue("host@example.test")).toBeTruthy();
    expect(screen.queryByText("Sent through Taylslate")).toBeNull();
  });

  it("replaces a hidden field with the read-only label and omits its key", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/io/pdf")) {
        return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
      }
      void init;
      return new Response(JSON.stringify({ io: null }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:fixture", revokeObjectURL: () => undefined });

    renderForm({ publisherContactHidden: true, advertiserContactHidden: true });
    expect(screen.queryByDisplayValue("brand@example.test")).toBeNull();
    expect(screen.queryByDisplayValue("host@example.test")).toBeNull();
    expect(screen.queryByDisplayValue("desk@example.test")).toBeNull();
    expect(screen.getAllByText("Sent through Taylslate").length).toBeGreaterThanOrEqual(3);

    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const save = fetchMock.mock.calls.find((call) => String(call[0]).endsWith("/io"));
    const saveBody = JSON.parse(String(save?.[1]?.body));
    expect(saveBody).not.toHaveProperty("publisher_contact_email");
    expect(saveBody).not.toHaveProperty("advertiser_contact_email");
    expect(saveBody).not.toHaveProperty("agency_contact_email");

    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some((call) => String(call[0]).endsWith("/io/pdf"))).toBe(true)
    );
    const pdf = fetchMock.mock.calls.find((call) => String(call[0]).endsWith("/io/pdf"));
    const pdfBody = JSON.parse(String(pdf?.[1]?.body));
    expect(pdfBody.io).not.toHaveProperty("publisher_contact_email");
    expect(pdfBody.io).not.toHaveProperty("advertiser_contact_email");
    expect(pdfBody.io).not.toHaveProperty("agency_contact_email");

    fireEvent.click(screen.getByRole("button", { name: "Send via Email" }));
    expect(screen.getByRole("heading", { name: "Send IO via Email" })).toBeTruthy();
    expect(screen.queryByText("brand@example.test")).toBeNull();
    expect(screen.queryByText("desk@example.test")).toBeNull();
    expect(screen.queryByText("host@example.test")).toBeNull();
  });
});

describe("IOGeneratorForm DocuSign button", () => {
  function renderDeal(extra: Record<string, unknown>) {
    return render(
      <IOGeneratorForm
        deal={{ ...deal, ...extra } as never}
        show={show as never}
        brand={brand as never}
        agent={agent as never}
      />
    );
  }

  it("hides the button on a host-read legacy deal and an outreach package", () => {
    renderForm();
    expect(screen.queryByRole("button", { name: "Send via DocuSign" })).toBeNull();
    cleanup();
    renderDeal({ ad_type: "package", outreach_id: "out-1" });
    expect(screen.queryByRole("button", { name: "Send via DocuSign" })).toBeNull();
    cleanup();
    renderDeal({ ad_type: "impression" });
    expect(screen.queryByRole("button", { name: "Send via DocuSign" })).toBeNull();
  });

  it("disables the button with the owner explanation and still offers email", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ verified_owner: false }), { status: 200 }))
    );
    renderDeal({ ad_type: "package" });
    const button = await screen.findByRole("button", { name: "Send via DocuSign" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(NO_VERIFIED_OWNER)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send via Email" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
