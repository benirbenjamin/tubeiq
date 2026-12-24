import { LegalShell } from "@/components/LegalShell";
import { useSeo } from "@/lib/seo";

export default function Disclaimer() {
  useSeo({
    title: "Disclaimer — TubeIQ YouTube SEO & Growth Tool",
    description:
      "Important information about TubeIQ: not affiliated with YouTube, Google, vidIQ or TubeBuddy; AI recommendations are estimates and channel changes require your approval.",
    path: "/disclaimer",
  });

  return (
    <LegalShell
      title="Disclaimer"
      subtitle="Important information about how TubeIQ works and what it does not guarantee."
    >
      <h2 className="text-lg font-semibold text-white">Not affiliated with YouTube or Google</h2>
      <p>
        TubeIQ is an independent product and is not endorsed by, affiliated with, or sponsored by
        YouTube, Google LLC, or any of their subsidiaries. YouTube is a trademark of Google LLC.
        vidIQ and TubeBuddy are trademarks of their respective owners; TubeIQ is an independent
        alternative and is not affiliated with either product.
      </p>

      <h2 className="text-lg font-semibold text-white">No guarantee of results</h2>
      <p>
        Growth, views, subscribers, watch time, click-through rate and revenue depend on many
        factors outside our control. Recommendations and expected benefits shown in the app are
        estimates, not promises. TubeIQ does not guarantee any particular outcome from using the
        Service.
      </p>

      <h2 className="text-lg font-semibold text-white">AI-generated recommendations</h2>
      <p>
        Analysis, suggestions, generated titles, descriptions, keywords, content ideas and
        thumbnails are produced by AI models and may contain errors or omit important context. You
        should review and edit any suggestion before applying it. TubeIQ never modifies your channel
        without your explicit approval.
      </p>

      <h2 className="text-lg font-semibold text-white">Analytics and data accuracy</h2>
      <p>
        Metrics displayed in TubeIQ come from YouTube Data API and YouTube Analytics for channels you
        authorize, plus public data for competitor lookups. Private analytics are only shown when you
        grant the required scopes; missing data is shown as unavailable rather than invented.
        Correlation between an optimization and a performance change does not prove causation.
      </p>

      <h2 className="text-lg font-semibold text-white">Third-party services</h2>
      <p>
        TubeIQ relies on third-party services including Google/YouTube APIs, OpenAI, DeepSeek and
        email delivery providers. Their availability, pricing and policies may change and may affect
        the Service.
      </p>

      <h2 className="text-lg font-semibold text-white">Limitation of liability</h2>
      <p>
        Use of TubeIQ is at your own discretion and risk. To the fullest extent permitted by law, we
        disclaim liability for any direct or indirect loss arising from use of the Service,
        including changes made to your YouTube channel with your approval.
      </p>

      <h2 className="text-lg font-semibold text-white">Questions</h2>
      <p>
        If anything here is unclear, submit a support ticket from the About page and we will respond.
      </p>
    </LegalShell>
  );
}
