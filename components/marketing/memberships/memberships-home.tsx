import type { ReactNode } from "react";
import { appBodyFont, appDisplayFont } from "@/lib/brand/app-fonts";
import { tokens } from "@/lib/brand/tokens";
import { mutedText, panel, primaryButton, radiusStyle } from "@/lib/brand/ui";
import { MarketingChrome } from "@/components/marketing/marketing-chrome";

const BOOKING_URL = "https://calendar.app.google/AQ28krLwxqMM8hbQ9";

const services = [
  {
    title: "Welcome and onboarding flows",
    body: "Turn new signups into engaged members on Patreon or Supercast.",
    Preview: WelcomePreview,
  },
  {
    title: "Failed-payment recovery and cancellation saves",
    body: "Keep paying members from quietly dropping off.",
    Preview: PaymentPreview,
  },
  {
    title: "Tier upgrades and annual conversions",
    body: "Move monthly members up tiers and onto annual plans.",
    Preview: TierPreview,
  },
  {
    title: "Member promos and campaigns",
    body: "Planned, written, designed, and sent, with host approval before anything goes out.",
    Preview: CampaignPreview,
  },
  {
    title: "Weekly numbers snapshot",
    body: "A plain-English weekly report on new members, cancels, failed payments, and net growth.",
    Preview: NumbersPreview,
  },
] as const;

const scopes = [
  {
    name: "Watch",
    body: "We monitor your numbers and flag issues.",
  },
  {
    name: "Run",
    body: "We operate your flows, saves, and member emails.",
  },
  {
    name: "Grow",
    body: "Everything in Run plus promos and tier strategy.",
  },
] as const;

const compareColumns = [
  "Taylslate",
  "Doing it yourself",
  "Hiring a VA",
  "Leaving it on autopilot",
] as const;

const compareRows = [
  {
    label: "Setup",
    cells: [
      "Done for you",
      "You learn and build it",
      "Depends on the VA",
      "Default platform settings",
    ],
  },
  {
    label: "Failed payments",
    cells: [
      "We follow up when a payment fails",
      "You check the list yourself",
      "Depends on the VA",
      "They wait until you look",
    ],
  },
  {
    label: "Member emails",
    cells: [
      "Written for you. Sent after you approve.",
      "You write and send each one",
      "Depends on the VA",
      "Generic platform mail",
    ],
  },
  {
    label: "Weekly reporting",
    cells: [
      "A plain-English snapshot each week",
      "You pull the numbers",
      "Depends on the VA",
      "A dashboard you open yourself",
    ],
  },
  {
    label: "Host time required",
    cells: [
      "A short review when we need a decision",
      "All of it",
      "Time spent managing the VA",
      "Time when something breaks",
    ],
  },
] as const;

const faqs = [
  {
    q: "Are you software or a team?",
    a: "A team that runs the tools you already have.",
  },
  {
    q: "Do I have to leave Patreon or Supercast?",
    a: "No. We work inside your current platform.",
  },
  {
    q: "Do you email my members without my approval?",
    a: "Never. You approve every campaign before it goes out.",
  },
  {
    q: "How much does it cost?",
    a: "Pricing depends on how much you want us to run. Book a quick 15-minute call and we'll walk through options.",
  },
  {
    q: "What happens in the first month?",
    a: "We set up your core flows, sync your member data, and launch your first campaign once you approve it.",
  },
] as const;

function BookCall({ className = "" }: { className?: string }) {
  return (
    <a
      href={BOOKING_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`${primaryButton} justify-center px-5 py-2.5 text-sm ${className}`}
      style={radiusStyle}
    >
      Book 15 minutes
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function PreviewFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-preview=""
      aria-hidden="true"
      className="mt-auto border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-canvas)] p-3"
      style={{ borderRadius: tokens.radius }}
    >
      <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--ts-accent-text)]">
        Example
      </p>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function WelcomePreview() {
  return (
    <PreviewFrame>
      <p className="text-sm font-semibold">Welcome</p>
      <p className={`mt-1 text-xs leading-relaxed ${mutedText}`}>
        You are in. Start here, say hello, and listen to this week&apos;s episode.
      </p>
    </PreviewFrame>
  );
}

function PaymentPreview() {
  return (
    <PreviewFrame>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Member payment</p>
          <p className={`text-xs ${mutedText}`}>Card needs an update</p>
        </div>
        <span
          className="shrink-0 border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-2 py-1 text-[11px] font-medium"
          style={radiusStyle}
        >
          Retry queued
        </span>
      </div>
    </PreviewFrame>
  );
}

function TierPreview() {
  return (
    <PreviewFrame>
      <div className="flex flex-wrap gap-2">
        <span
          className="border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-2 py-1 text-xs"
          style={radiusStyle}
        >
          Monthly
        </span>
        <span
          className="bg-[var(--ts-accent)] px-2 py-1 text-xs font-medium text-[var(--ts-accent-foreground)]"
          style={radiusStyle}
        >
          Supporter
        </span>
        <span
          className="border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-2 py-1 text-xs"
          style={radiusStyle}
        >
          Annual
        </span>
      </div>
      <p className={`mt-2 text-xs ${mutedText}`}>
        A monthly member, ready for the next tier.
      </p>
    </PreviewFrame>
  );
}

function CampaignPreview() {
  return (
    <PreviewFrame>
      <p className="text-sm font-medium">Member promo</p>
      <span
        className="mt-2 inline-flex bg-[var(--ts-band-brands)] px-2 py-1 text-[11px] font-medium text-[var(--ts-accent-text)]"
        style={radiusStyle}
      >
        Needs your approval
      </span>
    </PreviewFrame>
  );
}

function NumbersPreview() {
  const rows = [
    ["New members", "12"],
    ["Cancels", "3"],
    ["Failed payments", "2"],
    ["Net growth", "7"],
  ] as const;
  return (
    <PreviewFrame>
      <table className="w-full text-xs">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-[var(--ts-hairline-on-paper)] last:border-b-0">
              <th scope="row" className={`py-1.5 pr-3 text-left font-normal ${mutedText}`}>
                {label}
              </th>
              <td className="py-1.5 text-right font-medium">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PreviewFrame>
  );
}

export function MembershipsHome() {
  return (
    <MarketingChrome
      wide
      tone="ink-gold"
      membershipsCurrent
      className={`${appDisplayFont.variable} ${appBodyFont.variable}`}
    >
      <main className="flex-1">
        <section data-section="hero" className="mx-auto max-w-6xl px-6 pt-16 pb-16 sm:pt-20">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--ts-accent-text)]">
            Taylslate Membership Services
          </p>
          <h1 className="mt-4 max-w-4xl text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
            Platforms give you support. We give you an operator.
          </h1>
          <p className={`mt-6 max-w-2xl text-base leading-relaxed sm:text-lg ${mutedText}`}>
            Your platform gives you the tools. We run them for you: welcoming new members,
            saving failed payments, moving people up tiers, and running promos.
          </p>
          <div className="mt-8">
            <BookCall />
          </div>
        </section>

        <section
          data-section="what-we-run"
          className="border-t border-[var(--ts-hairline-on-paper)]"
          aria-labelledby="what-we-run-heading"
        >
          <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
            <h2
              id="what-we-run-heading"
              className="text-2xl font-semibold tracking-tight sm:text-3xl"
            >
              What we run
            </h2>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
              {services.map((service, index) => (
                <li
                  key={service.title}
                  className={`${panel} flex h-full flex-col p-6 ${
                    index >= 3 ? "lg:col-span-3" : "lg:col-span-2"
                  }`}
                  style={radiusStyle}
                >
                  <h3 className="text-lg font-semibold tracking-tight">{service.title}</h3>
                  <p className={`mt-2 mb-5 text-sm leading-relaxed ${mutedText}`}>{service.body}</p>
                  <service.Preview />
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          data-section="proof"
          className="border-t border-[var(--ts-hairline-on-paper)] bg-[var(--ts-band-brands)]"
          aria-labelledby="proof-heading"
        >
          <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--ts-accent-text)]">
              Recent result
            </p>
            <p
              id="proof-heading"
              className="mt-4 max-w-3xl text-xl font-semibold leading-snug tracking-tight sm:text-2xl"
            >
              We recently helped a show more than triple its usual member signups in a 10-day promo.
            </p>
          </div>
        </section>

        <section
          data-section="how-it-works"
          className="border-t border-[var(--ts-hairline-on-paper)] bg-[var(--ts-band-shows)]"
          aria-labelledby="how-it-works-heading"
        >
          <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
            <h2
              id="how-it-works-heading"
              className="text-2xl font-semibold tracking-tight sm:text-3xl"
            >
              How it works
            </h2>
            <ol className="mt-10 grid gap-4 lg:grid-cols-3">
              <li className={`${panel} p-6`} style={radiusStyle}>
                <p className="text-[11px] font-medium tracking-[0.16em] text-[var(--ts-accent-text)]">
                  01
                </p>
                <h3 className="mt-2 text-lg font-semibold tracking-tight">Setup</h3>
                <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>
                  Connect your membership platform and email, and we build your core flows and
                  automations.
                </p>
              </li>
              <li className={`${panel} p-6`} style={radiusStyle}>
                <p className="text-[11px] font-medium tracking-[0.16em] text-[var(--ts-accent-text)]">
                  02
                </p>
                <h3 className="mt-2 text-lg font-semibold tracking-tight">We run it</h3>
                <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>
                  Choose how much you want off your plate: Watch, Run, or Grow.
                </p>
                <ul className="mt-4 space-y-3">
                  {scopes.map((scope) => (
                    <li key={scope.name}>
                      <p className="text-sm font-medium">{scope.name}</p>
                      <p className={`mt-0.5 text-sm leading-relaxed ${mutedText}`}>{scope.body}</p>
                    </li>
                  ))}
                </ul>
              </li>
              <li className={`${panel} p-6`} style={radiusStyle}>
                <p className="text-[11px] font-medium tracking-[0.16em] text-[var(--ts-accent-text)]">
                  03
                </p>
                <h3 className="mt-2 text-lg font-semibold tracking-tight">We grow it</h3>
                <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>
                  Promos, tier strategy, and priority access to sponsors through Taylslate.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <section
          data-section="comparison"
          className="border-t border-[var(--ts-hairline-on-paper)]"
          aria-labelledby="compare-heading"
        >
          <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
            <h2 id="compare-heading" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Taylslate vs. your other options
            </h2>
            <div className={`${panel} mt-10 overflow-x-auto`} style={radiusStyle} tabIndex={0}>
              <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
                <caption className="sr-only">
                  Taylslate compared with doing it yourself, hiring a VA, and leaving it on
                  autopilot.
                </caption>
                <thead>
                  <tr className="border-b border-[var(--ts-hairline-on-paper)]">
                    <th
                      scope="col"
                      className="sticky left-0 z-10 bg-[var(--ts-paper)] px-4 py-3 font-medium"
                    >
                      <span className="sr-only">Topic</span>
                    </th>
                    {compareColumns.map((column) => (
                      <th
                        key={column}
                        scope="col"
                        className={`px-4 py-3 font-medium ${
                          column === "Taylslate" ? "bg-[var(--ts-band-brands)]" : ""
                        }`}
                      >
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {compareRows.map((row) => (
                    <tr key={row.label} className="border-b border-[var(--ts-hairline-on-paper)] last:border-b-0">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 bg-[var(--ts-paper)] px-4 py-3 font-medium"
                      >
                        {row.label}
                      </th>
                      {row.cells.map((cell, index) => (
                        <td
                          key={compareColumns[index]}
                          className={`px-4 py-3 align-top leading-relaxed ${
                            index === 0
                              ? "bg-[var(--ts-band-brands)] text-[var(--ts-ink-on-paper)]"
                              : mutedText
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={`mt-3 text-xs sm:sr-only ${mutedText}`}>
              Scroll sideways to read every column.
            </p>
          </div>
        </section>

        <section
          data-section="faq"
          className="border-t border-[var(--ts-hairline-on-paper)]"
          aria-labelledby="faq-heading"
        >
          <div className="mx-auto max-w-3xl px-6 py-16 sm:py-20">
            <h2 id="faq-heading" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Straight answers
            </h2>
            <div className="mt-8 border-t border-[var(--ts-hairline-on-paper)]">
              {faqs.map((faq) => (
                <details
                  key={faq.q}
                  className="group border-b border-[var(--ts-hairline-on-paper)]"
                >
                  <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-4 py-4 text-base font-medium hover:text-[var(--ts-accent-text)] [&::-webkit-details-marker]:hidden [&::marker]:content-none">
                    <span>{faq.q}</span>
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-2 w-2 shrink-0 border-b border-r border-[var(--ts-ink-on-paper)] rotate-45 transition-transform group-open:-rotate-135"
                    />
                  </summary>
                  <p className={`max-w-2xl pb-4 text-sm leading-relaxed ${mutedText}`}>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section
          data-section="close"
          className="border-t border-[var(--ts-hairline-on-paper)] bg-[var(--ts-band-brands)]"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-16 sm:flex-row sm:items-end sm:justify-between sm:py-20">
            <h2 className="max-w-xl text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">
              We only take on a handful of shows so each one gets our full attention.
            </h2>
            <BookCall className="shrink-0" />
          </div>
        </section>
      </main>
    </MarketingChrome>
  );
}
