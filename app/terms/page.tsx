import type { Metadata } from "next";
import {
  DataUseCopy,
  LegalBodyLink,
  LegalDocument,
  LegalSection,
} from "@/components/marketing/legal-document";
import { publicMetadata } from "@/lib/marketing/site";

export const CONSENT_LINE =
  "Taylslate may use aggregated, anonymized data from deals booked and completed through Taylslate to improve pricing and recommendations. Aggregates never identify a brand, and each one combines at least five brands. Files you upload stay private unless you choose to share them.";

export const metadata: Metadata = publicMetadata("/terms");

export default function TermsPage() {
  return (
    <LegalDocument title="Terms of Service">
      <p>
        These terms are written for Taylslate LLC, a California limited
        liability company. Effective date: December 6, 2026.
      </p>

      <LegalSection heading="Who may use Taylslate">
        <p>
          Taylslate is for brands, shows, and Sales Agent / Manager accounts.
          A brand plans and buys host-read sponsorships. A show receives
          offers and delivers the reads. A Sales Agent / Manager represents
          shows. An agency account can also sign up to manage campaigns for
          brand clients.
        </p>
      </LegalSection>

      <LegalSection heading="Accounts and sign-in">
        <p>
          You need an account. You sign in with a 6-digit code sent to your
          email, or with a password.
          You must be at least 18 to open an account, and you state that you
          have authority to bind the company you represent.
        </p>
      </LegalSection>

      <LegalSection heading="What Taylslate does">
        <p>
          Taylslate is software for podcast and long-form YouTube sponsorships.
          A brand can run discovery, send outreach, and receive an insertion
          order. That order is signed through DocuSign. Taylslate also
          facilitates payment, as described under Payments.
        </p>
      </LegalSection>

      <LegalSection heading="YouTube">
        <p>
          Taylslate uses YouTube API Services. If you connect a YouTube channel
          or use a feature that shows YouTube data, you agree to be bound by
          the YouTube Terms of Service (
          <LegalBodyLink href="https://www.youtube.com/t/terms">
            https://www.youtube.com/t/terms
          </LegalBodyLink>
          ). How Taylslate handles Google data is in the{" "}
          <LegalBodyLink href="/privacy">Privacy Policy</LegalBodyLink>.
        </p>
      </LegalSection>

      <LegalSection heading="How we use data">
        <DataUseCopy consentLine={CONSENT_LINE} />
      </LegalSection>

      <LegalSection heading="User content and uploads">
        <p>
          You may submit a campaign brief, brand or show profile details, and
          uploaded past-campaign files (CSV, XLSX, or PDF). You grant
          Taylslate a license to host and process that material so we can
          operate the service for you. An uploaded file
          stays private to the brand that uploaded
          it unless that brand opts in, as described under How we use data.
        </p>
      </LegalSection>

      <LegalSection heading="Payments">
        <p>
          When a booking pays through Taylslate, the brand saves a card with
          Stripe. The card is set up at signature and kept on file. Taylslate
          does not store the card number. Stripe does.
        </p>
        <p>
          The ad deal is a contract between the brand and the show. Taylslate
          is not a party to that contract. A brand is charged only for a read
          that has been verified as delivered. If the ad does not run, the
          brand does not pay. The platform fee applies only to reads that
          ran. Plan subscriptions are billed monthly as listed on the pricing
          page. The show is paid out through Stripe Connect
          after that charge succeeds. A show may request an early payout for a
          fee. The platform fee sits on the brand side: the brand is charged
          the rate on the insertion order plus the platform fee, and the show
          is paid the rate on the order. See current prices and fees on the{" "}
          <LegalBodyLink href="/#pricing">pricing page</LegalBodyLink>.
        </p>
        <p>
          If an insertion order is marked to pay outside Taylslate, that order
          uses the payment wording written on it, and the card charge above
          does not apply.
        </p>
        <p>
          Fees are charged as listed on the{" "}
          <LegalBodyLink href="/#pricing">pricing page</LegalBodyLink> through
          our payment processor. Fees are non-refundable except where the law
          requires otherwise. A failed charge may pause paid features. A
          chargeback may lead to suspension.
        </p>
      </LegalSection>

      <LegalSection heading="Acceptable use and take-down">
        <p>
          Do not use Taylslate for unlawful activity, and do not upload
          material you do not have the right to share. The insertion order
          Taylslate generates includes a morality and take-down clause between
          the advertiser and the publisher. We may suspend an account, or
          remove material, when these terms are broken.
        </p>
      </LegalSection>

      <LegalSection heading="Deal terms live in the insertion order">
        <p>
          The advertising terms for a booking live in the insertion order the
          brand and the show sign. On the order Taylslate generates, the
          signature lines are Advertiser and Publisher. An on-platform order
          says the brand is charged the rate on the order plus the platform
          fee, and the show is paid the full rate on the order. The order can
          name an agency of record when one is set. Taylslate provides software
          and is not a party to advertising agreements between brands and
          shows, unless a written agreement says otherwise.
        </p>
      </LegalSection>

      <LegalSection heading="Disclaimers">
        <p>
          The service is provided as is and as available. To the extent the
          law allows, Taylslate disclaims implied warranties, including
          merchantability, fitness for a particular purpose, and
          non-infringement. Discovery scores, download estimates, and
          recommendations are not a promise of results. These terms do not
          promise a refund, an uptime level, or a particular advertising
          result.
        </p>
      </LegalSection>

      <LegalSection heading="Limitation of liability">
        <p>
          To the extent the law allows, Taylslate is not liable for indirect,
          incidental, special, consequential, or punitive damages, or for
          lost profits or lost data. Taylslate&apos;s total liability for a
          claim is limited to the greater of the fees you paid to Taylslate
          in the 12 months before the claim or $100.
        </p>
      </LegalSection>

      <LegalSection heading="Termination">
        <p>
          You may stop using the service at any time, and you may ask us to
          close your account by emailing{" "}
          <LegalBodyLink href="mailto:hello@taylslate.com">
            hello@taylslate.com
          </LegalBodyLink>
          . We may suspend or close an account for breach of these terms,
          fraud, or legal risk. Closing an account does not cancel fees
          already due. Clauses that by their nature survive termination still
          apply, including payment terms, disclaimers, and limits on
          liability.
        </p>
      </LegalSection>

      <LegalSection heading="Changes to these terms">
        <p>
          If we change these terms, we post the new version on this page and
          update the effective date. The new version applies when it is
          posted, unless the page states a later date. Continued use of
          Taylslate after that date means you accept the updated terms.
        </p>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          Taylslate LLC
          <br />
          a California limited liability company
          <br />
          30 E Broadway, Suite 203 #1340, Salt Lake City, UT 84111
          <br />
          Legal contact:{" "}
          <LegalBodyLink href="mailto:hello@taylslate.com">
            hello@taylslate.com
          </LegalBodyLink>
          <br />
          Governing law: Utah
          <br />
          Venue: the state and federal courts located in Salt Lake County, Utah
          <br />
          Effective date: December 6, 2026
        </p>
        <p>
          The privacy policy is at{" "}
          <LegalBodyLink href="/privacy">Privacy Policy</LegalBodyLink>.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
