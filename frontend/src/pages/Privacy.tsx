import { Link } from "react-router-dom";
import { LegalShell } from "@/components/LegalShell";
import { useSeo } from "@/lib/seo";

const sectionHeading = "text-lg font-semibold text-white";

export default function Privacy() {
  useSeo({
    title: "Privacy Policy — TubeIQ AI YouTube SEO & Growth Tool",
    description:
      "Read the TubeIQ Privacy Policy: what data we collect, how we use YouTube and Google user data, our Google API Services Limited Use disclosure, data retention, account deletion, security and your privacy rights.",
    path: "/privacy",
  });

  return (
    <LegalShell
      title="Privacy Policy"
      subtitle="Last updated: December 24, 2026"
    >
      <p>
        This Privacy Policy explains how TubeIQ ("TubeIQ", "we", "us" or "our") collects, uses, stores,
        shares and protects information when you use the TubeIQ website, application and related
        services (collectively, the "Service"). TubeIQ is an AI-powered YouTube growth and
        optimization platform that helps creators analyze their YouTube channels, generate SEO
        recommendations and content ideas, create thumbnails and apply changes they approve.
      </p>
      <p>
        By using the Service you agree to this Privacy Policy. If you do not agree, please do not use
        the Service. This policy applies to the TubeIQ Service and does not apply to third-party
        websites or services that we do not control, including YouTube, Google, vidIQ, TubeBuddy or
        payment providers.
      </p>

      <h2 className={sectionHeading}>1. Who we are and how to contact us</h2>
      <p>
        TubeIQ is an independent software service operated by the TubeIQ team. For privacy questions,
        data access or deletion requests, or any concern about how your information is handled, you
        can contact us by email at{" "}
        <a href="mailto:benirabok@gmail.com" className="text-primary hover:underline">
          benirabok@gmail.com
        </a>{" "}
        or through the support ticket form on our{" "}
        <Link to="/about#contact" className="text-primary hover:underline">
          About page
        </Link>
        . We aim to respond to privacy requests within 30 days.
      </p>

      <h2 className={sectionHeading}>2. Information we collect</h2>
      <p>We collect only the information needed to provide and secure the Service:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Account information.</strong> Your full name, email address, password (stored only
          as a bcrypt hash, never in plain text), optional phone number and country, your account
          role and preferences, and whether your email is verified.
        </li>
        <li>
          <strong>Google and YouTube information.</strong> When you connect a YouTube channel with
          Google OAuth, we receive your Google account identifier, email address, basic profile
          information and OAuth access and refresh tokens. With your authorization we access YouTube
          channel details, video metadata, thumbnails, public statistics, comments and YouTube
          Analytics reports for the channels you connect.
        </li>
        <li>
          <strong>Content and usage data.</strong> Videos and channels you add, analyses and
          AI-generated titles, descriptions, keywords, tags, thumbnail concepts, content ideas,
          calendars, competitor searches, optimization recommendations and the history of changes
          you approve.
        </li>
        <li>
          <strong>Billing and credits data.</strong> Plan and subscription status, AI credit balance
          and purchase records. Payments are processed by our payment provider (BenixPay); we do
          not receive or store your full card details.
        </li>
        <li>
          <strong>Technical and security data.</strong> IP address, browser and device information,
          request logs, session identifiers (stored as SHA-256 hashes), audit events and security
          records used to protect the Service.
        </li>
        <li>
          <strong>Communications.</strong> Support tickets, replies and any other information you
          choose to send us.
        </li>
      </ul>

      <h2 className={sectionHeading}>3. How we use your information</h2>
      <p>We use the information we collect to:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>create and manage your account, authenticate you and keep your sessions secure;</li>
        <li>
          connect to YouTube at your request, sync your channel and video data, and display your
          private analytics inside your workspace;
        </li>
        <li>
          generate AI analyses, health scores, SEO recommendations, titles, descriptions, keywords,
          tags, thumbnail concepts, content ideas and content calendars;
        </li>
        <li>
          apply metadata, thumbnail, visibility/scheduling, channel settings, comment reply or
          deletion actions to YouTube only after you explicitly approve them, and record those
          changes so you can review or roll them back where supported;
        </li>
        <li>track AI credit usage, process subscription and credit purchases and prevent abuse;</li>
        <li>provide customer support and respond to your requests;</li>
        <li>monitor, secure and improve the Service, including rate limiting and fraud prevention;</li>
        <li>comply with applicable law and enforce our Terms of Service.</li>
      </ul>

      <h2 className={sectionHeading}>4. Google API Services and Limited Use disclosure</h2>
      <p>
        TubeIQ uses YouTube API Services and Google OAuth. You can review YouTube's Terms of Service
        at{" "}
        <a
          href="https://www.youtube.com/t/terms"
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          https://www.youtube.com/t/terms
        </a>{" "}
        and Google's Privacy Policy at{" "}
        <a
          href="https://policies.google.com/privacy"
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          https://policies.google.com/privacy
        </a>
        .
      </p>
      <p>
        When you connect a channel we request the following Google permissions: YouTube access
        (including read access to your channel, videos and comments, and the ability to update video
        metadata and thumbnails, change video visibility or schedule publishing, delete videos you
        approve for deletion, update channel settings and post comment replies when you approve a
        change), YouTube Analytics read-only access, and basic OpenID, email and profile information. We use these permissions solely to provide the
        features you request, such as syncing your channel, generating recommendations and applying
        approved updates.
      </p>
      <p>
        <strong>Limited Use.</strong> TubeIQ's use and transfer to any other app of information
        received from Google APIs will adhere to the{" "}
        <a
          href="https://developers.google.com/terms/api-services-user-data-policy"
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. In particular, we do not sell Google user data, do
        not use it for advertising, do not use it to determine creditworthiness or for lending
        purposes, and do not allow humans to read it except with your explicit consent, for security
        or legal purposes, or as necessary to comply with applicable law. We do not transfer Google
        user data to third parties except as needed to provide or improve the Service's user-facing
        features, to comply with law, or as part of a merger, acquisition or sale of assets with
        appropriate confidentiality protections.
      </p>
      <p>
        You can revoke TubeIQ's access to your Google account at any time from your Google Account
        permissions page (myaccount.google.com/permissions) or by disconnecting the channel in
        TubeIQ's Connected Channels page. Revoking access stops future API access; see section 7 for
        how to delete data we already hold.
      </p>

      <h2 className={sectionHeading}>5. How we share information</h2>
      <p>
        We do not sell your personal information. We share information only with service providers
        that help us operate the Service, under appropriate confidentiality and data protection
        obligations:
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Google and YouTube APIs</strong> — to authenticate you, sync channel data and apply
          updates you approve;
        </li>
        <li>
          <strong>AI providers</strong> — DeepSeek for text analysis and recommendations and OpenAI
          for image generation. We send only the channel or video context needed to produce the
          requested result;
        </li>
        <li>
          <strong>Hosting and infrastructure providers</strong> — Vercel for application hosting and
          a managed PostgreSQL database provider for storage;
        </li>
        <li>
          <strong>Email delivery providers</strong> — such as Resend or SMTP providers, used to send
          verification codes and password reset emails;
        </li>
        <li>
          <strong>Payment provider</strong> — BenixPay for processing plan and credit purchases;
        </li>
        <li>
          <strong>Legal and safety</strong> — we may disclose information if required by law, valid
          legal process or to protect the rights, safety and security of TubeIQ, our users or the
          public.
        </li>
      </ul>

      <h2 className={sectionHeading}>6. Cookies and local storage</h2>
      <p>
        TubeIQ uses essential cookies to keep you signed in and to remember your device. The session
        cookie is HTTP-only, Secure in production and SameSite=Lax. We do not use third-party
        advertising cookies, cross-site tracking pixels or sell cookie data. You can clear cookies in
        your browser at any time, but you will be signed out of the Service.
      </p>

      <h2 className={sectionHeading}>7. Data retention and deletion</h2>
      <p>
        We keep your account and channel data for as long as your account is active or as needed to
        provide the Service. You can delete your account at any time from Settings, which removes
        your account data and disconnects connected channels. You can also request deletion by
        emailing us or submitting a support ticket. When you delete your account we remove or
        anonymize personal information and stored OAuth tokens, except where we must retain limited
        records to comply with legal obligations, resolve disputes or prevent fraud. Backups may
        retain deleted data for a limited period before being overwritten.
      </p>
      <p>
        To disconnect YouTube without deleting your TubeIQ account, use Connected Channels or revoke
        access in your Google Account. To request deletion of YouTube data we have already stored,
        contact us and we will remove it from your workspace.
      </p>

      <h2 className={sectionHeading}>8. Security</h2>
      <p>
        We take reasonable technical and organizational measures to protect your information,
        including AES-256-GCM encryption of OAuth tokens, bcrypt password hashing, SHA-256 hashed
        session tokens, HTTPS/TLS transport, strict per-user data isolation, rate limiting, CSRF
        protection and security headers. No method of transmission or storage is completely secure,
        so we cannot guarantee absolute security. If we become aware of a data breach affecting your
        personal information, we will notify you and the relevant authorities as required by law.
      </p>

      <h2 className={sectionHeading}>9. Your rights and choices</h2>
      <p>
        Depending on where you live, you may have the right to access, correct, delete or export
        your personal information, to object to or restrict certain processing, to withdraw consent
        and to lodge a complaint with your local data protection authority. You can exercise most
        rights directly in the app (Settings and Connected Channels) or by contacting us. We will
        verify your request before acting on it and will respond within the timeframe required by
        applicable law.
      </p>

      <h2 className={sectionHeading}>10. International transfers</h2>
      <p>
        TubeIQ and its service providers may process and store information in countries other than
        your own, including the United States. Where required, we rely on appropriate safeguards
        such as standard contractual clauses for international transfers. By using the Service you
        understand that your information may be transferred to and processed in these locations.
      </p>

      <h2 className={sectionHeading}>11. Children's privacy</h2>
      <p>
        The Service is not directed to children under 13 years of age (or under 16 where required by
        local law). We do not knowingly collect personal information from children. If you believe a
        child has provided us with personal information, contact us and we will delete it.
      </p>

      <h2 className={sectionHeading}>12. Changes to this Privacy Policy</h2>
      <p>
        We may update this Privacy Policy from time to time to reflect changes in the Service, our
        practices or the law. We will update the "Last updated" date at the top of this page and,
        where appropriate, notify you in the app or by email. Continued use of the Service after a
        change means you accept the updated policy.
      </p>

      <h2 className={sectionHeading}>13. Contact us</h2>
      <p>
        For privacy questions, data access or deletion requests, or to report a security concern,
        email{" "}
        <a href="mailto:benirabok@gmail.com" className="text-primary hover:underline">
          benirabok@gmail.com
        </a>{" "}
        or submit a support ticket on the{" "}
        <Link to="/about#contact" className="text-primary hover:underline">
          About page
        </Link>
        .
      </p>

      <p className="text-xs text-muted-foreground">
        See also our <Link to="/terms" className="text-primary hover:underline">Terms of Service</Link>{" "}
        and <Link to="/disclaimer" className="text-primary hover:underline">Disclaimer</Link>.
      </p>
    </LegalShell>
  );
}
