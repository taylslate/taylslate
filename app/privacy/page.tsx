import type { Metadata } from "next";
import {
  DataUseCopy,
  LegalBodyLink,
  LegalDocument,
  LegalSection,
} from "@/components/marketing/legal-document";
import { PODCAST_INDEX_CREDIT } from "@/lib/catalog/credit";
import { publicMetadata } from "@/lib/marketing/site";
import { CONSENT_LINE } from "@/app/terms/page";

export const metadata: Metadata = publicMetadata("/privacy");

export default function PrivacyPage() {
  return (
    <LegalDocument title="Privacy Policy">
      <p>
        This policy describes what Taylslate LLC collects and how that
        information is used. It is not legal advice. Effective date:
        December 6, 2026.
      </p>

      <LegalSection heading="What we collect">
        <p>When you use Taylslate, we collect:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Account email and name.</li>
          <li>Company.</li>
          <li>Brand and show profile data.</li>
          <li>Campaign briefs.</li>
          <li>Uploaded past-campaign files.</li>
          <li>
            Deal and payment records, including amounts, status, and Stripe
            identifiers. Taylslate does not store card numbers.
          </li>
          <li>
            Usage logs the app writes when something happens, such as a deal
            update or an operation record.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="How we use it">
        <p>
          We use this information only to operate, secure, and improve the
          service. That includes accounts, discovery, outreach, insertion
          orders, signatures, payments, and a record of what happened. We do
          not sell your data.
        </p>
      </LegalSection>

      <LegalSection heading="Google and YouTube data">
        <p>
          Taylslate uses YouTube API Services and complies with the YouTube
          API Services policies. By connecting a YouTube channel you also
          agree to the YouTube Terms of Service (
          <LegalBodyLink href="https://www.youtube.com/t/terms">
            https://www.youtube.com/t/terms
          </LegalBodyLink>
          ). Google&apos;s Privacy Policy is at{" "}
          <LegalBodyLink href="https://policies.google.com/privacy">
            https://policies.google.com/privacy
          </LegalBodyLink>
          .
        </p>
        <p>
          If you are a creator and choose to connect your YouTube channel,
          Taylslate asks Google for two permissions. youtube.force-ssl lets us
          read the caption tracks of videos on your channel. Google does not
          offer a narrower permission for captions, and it also allows changes
          to your channel; Taylslate never uploads, edits, deletes or posts
          anything. yt-analytics.readonly lets us read YouTube Analytics for
          videos on your Taylslate deals.
        </p>
        <p>
          What we store: your channel ID and title; the caption text for a
          video that is tied to one of your Taylslate deals, and the part of
          it that contains the sponsor read; for those videos only, views,
          estimated minutes watched, average view duration and the audience
          retention points around the sponsor read; and the Google access and
          refresh tokens, encrypted.
        </p>
        <p>
          Why we use it: only to check that a booked sponsor read aired as
          agreed and to record delivery for that deal. We do not use Google
          user data for advertising, we do not sell it, and we do not use it
          to train AI models. Results from Google data are not used in pooled
          anonymized data or to improve Taylslate for other users.
        </p>
        <p>
          Who can see it: you, and Taylslate staff who review a sponsor read.
          Brands do not see your captions or analytics.
        </p>
        <p>
          Caption text and the sponsor-read excerpt are deleted 30 days after
          we fetch them. The result of the check (if the read was found, its
          position and length) stays with the deal record. Analytics values
          are kept while your channel stays connected, and we re-check your
          authorization at least every 30 days. If your authorization lapses
          and you do not reconnect, we delete your Google data 30 days later.
          If you disconnect in Taylslate, we revoke our access at Google,
          delete your tokens right away, and delete the remaining Google data
          within 7 days. If you remove Taylslate at Google, we treat that as a lapsed
          authorization and delete your tokens when our daily check detects
          it. We delete caption text and the sponsor-read excerpt within 30
          days of fetch. We re-check authorization at least every 30 days.
          We delete stored Google user data when you disconnect in
          Taylslate, when you ask us to, or when a lapsed authorization
          reaches the periods above. Analytics values are kept only while
          the channel stays connected.
        </p>
        <p>
          Disconnect at any time on{" "}
          <LegalBodyLink href="https://www.taylslate.com/settings/youtube">
            www.taylslate.com/settings/youtube
          </LegalBodyLink>
          , or remove Taylslate at{" "}
          <LegalBodyLink href="https://security.google.com/settings/security/permissions">
            https://security.google.com/settings/security/permissions
          </LegalBodyLink>
          .
        </p>
        <p>
          Taylslate&apos;s use and transfer to any other app of information
          received from Google APIs will adhere to the Google API Services User
          Data Policy (
          <LegalBodyLink href="https://developers.google.com/terms/api-services-user-data-policy">
            https://developers.google.com/terms/api-services-user-data-policy
          </LegalBodyLink>
          ), including the Limited Use requirements.
        </p>
        <p>
          Separately, Taylslate stores public YouTube channel data (title,
          description, thumbnail, subscriber, video and view counts) through
          the YouTube Data API to help brands find creators. It is refreshed or
          deleted within 30 days.
        </p>
      </LegalSection>

      <LegalSection heading="Pooled anonymized data">
        <DataUseCopy consentLine={CONSENT_LINE} />
      </LegalSection>

      <LegalSection heading="Service providers">
        <p>
          These providers process data for the purpose named. Each one is in
          use in this product.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Supabase: database and auth.</li>
          <li>Vercel: hosting.</li>
          <li>Stripe: payments and payouts.</li>
          <li>DocuSign: e-signature.</li>
          <li>Resend: email.</li>
          <li>Anthropic: AI copy and scoring.</li>
          <li>Podscan: public podcast show data.</li>
          <li>
            {PODCAST_INDEX_CREDIT}. We store it and use it to help brands find
            shows. We do not call the Podcast Index API.
          </li>
          <li>
            Deepgram: aircheck transcription. Episode audio is sent to
            Deepgram for transcription.
          </li>
          <li>
            OpenAI Whisper: fallback aircheck transcription. Episode audio
            is sent to OpenAI for transcription when Deepgram is not used.
          </li>
          <li>
            Google (YouTube Data API and YouTube Analytics API): public channel
            data, and, for creators who connect a channel, the data described
            under Google and YouTube data.
          </li>
          <li>
            Cloudflare Turnstile: bot check on login, signup, and
            forgot-password.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Show owners who are not users">
        <p>
          Some shows in the catalog are not run by a Taylslate account. For
          those shows we store a public author name from the Podcast Index
          directory dump. We use that name to search for shows, and a brand
          can see it listed with the show as the network or publisher name. We also store an owner email when
          that show&apos;s public RSS feed includes one. {PODCAST_INDEX_CREDIT}.
          We do not call the Podcast Index API.
        </p>
        <p>
          We do not show that email to brands. We may send one message to
          that address inviting the owner to claim the show on Taylslate,
          with a way to opt out of further mail. We do not use it for any
          other outreach. Discovery does not load it. We keep the
          email with that show&apos;s catalog record. There is no automatic
          deletion. A later catalog import can replace or clear the stored
          email if the public feed no longer includes it.
        </p>
        <p>
          Shows that come from Podscan also include a publisher name from
          Podscan. A brand can see that name listed with the show. We also
          store emails from Podscan and from a show&apos;s public RSS feed on
          an internal contact list. Signed-in users cannot read that list.
          The server uses those emails only to match a show to the account
          that accepted or signed a deal, and only when the outreach address
          is one of those emails.
        </p>
        <p>
          If you are the owner named on a public feed and you want that email
          corrected or removed, write to{" "}
          <LegalBodyLink href="mailto:hello@taylslate.com">
            hello@taylslate.com
          </LegalBodyLink>
          .
        </p>
      </LegalSection>

      <LegalSection heading="Retention">
        <p>
          We keep account, profile, brief, upload, deal, payment, and log data
          while your account is active, and for as long as we need it for
          legal, tax, and billing obligations. We then delete or anonymize
          it. You can ask us to delete your data by emailing{" "}
          <LegalBodyLink href="mailto:hello@taylslate.com">
            hello@taylslate.com
          </LegalBodyLink>
          .
        </p>
      </LegalSection>

      <LegalSection heading="Security">
        <p>
          You sign in with a 6-digit code sent to your email, or with a
          password. Database access for a signed-in user is
          limited by row rules, and server-side writes use a separate service
          credential. Card numbers are collected by Stripe, not stored by
          Taylslate. We use reasonable administrative and technical
          safeguards, encryption in transit, and access controls. No
          transmission is guaranteed to be secure.
        </p>
      </LegalSection>

      <LegalSection heading="Your rights">
        <p>
          Email{" "}
          <LegalBodyLink href="mailto:hello@taylslate.com">
            hello@taylslate.com
          </LegalBodyLink>{" "}
          to ask for access to, correction of, or deletion of your account
          data. You can also disconnect YouTube as described under Google and
          YouTube data. We handle a request sent to that address as described
          under Retention.
        </p>
      </LegalSection>

      <LegalSection heading="Cookies">
        <p>
          Taylslate sets cookies to keep you signed in. Those are the
          authentication session cookies. It also sets a short-lived cookie so
          a password reset form opens only after a recovery link, a short-lived
          cookie that returns a show to an outreach page after onboarding, and
          cookies an internal admin uses to switch a test view and to return
          to the admin account. Connecting a YouTube channel sets a
          short-lived cookie (10 minutes) that protects the Google sign-in
          step.
        </p>
        <p>
          Taylslate does not install an advertising pixel or a third-party
          analytics script in this application. Login, signup, and
          forgot-password load a Cloudflare Turnstile script for a bot check.
          That script may store a short-lived token in the browser for the
          check. A host such as Vercel or Supabase may also set cookies that
          Taylslate does not control.
        </p>
      </LegalSection>

      <LegalSection heading="Children">
        <p>
          Taylslate is not directed to children under 18. You must be at least
          18 to use Taylslate.
        </p>
      </LegalSection>

      <LegalSection heading="Changes">
        <p>
          If we change this policy, we post the new version on this page and
          update the effective date. The new version applies when it is
          posted, unless the page states a later date.
        </p>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          Taylslate LLC
          <br />
          30 E Broadway, Suite 203 #1340, Salt Lake City, UT 84111
          <br />
          Privacy contact:{" "}
          <LegalBodyLink href="mailto:hello@taylslate.com">
            hello@taylslate.com
          </LegalBodyLink>
        </p>
        <p>
          The terms of service are at{" "}
          <LegalBodyLink href="/terms">Terms of Service</LegalBodyLink>.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
