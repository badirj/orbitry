import { LegalPage } from '@/components/Marketing';

export const metadata = { title: 'Terms of Service · Orbitry' };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="December 12, 2026">
      <p>
        These terms apply to the hosted Orbitry service at app.orbitry.co (&quot;Orbitry&quot;, &quot;we&quot;). By creating an account you agree to them. The open-source
        code is licensed separately under the license in its repository.
      </p>

      <h2>Your account</h2>
      <p>
        You need to be at least 16 and able to agree to these terms for yourself or for the business you represent. Keep your password and API keys safe: you are
        responsible for what happens under your account, including actions taken by AI agents and API keys you create.
      </p>

      <h2>Connected tools</h2>
      <p>
        When you connect a store, ad network or other tool, you confirm you are allowed to, and you authorize Orbitry to read data and, where you enable it, to make
        changes there on your behalf. Those tools have their own terms, which still apply. Changes Orbitry makes follow the guardrails and approvals you set; you
        remain responsible for your ad accounts and their spend.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>No breaking the law, infringing others&apos; rights, or sending spam through the publishing features.</li>
        <li>No attempts to break, overload or get around the security of the service.</li>
        <li>No reselling the service or scraping it, except through the API within its limits.</li>
      </ul>

      <h2>Plans and payment</h2>
      <p>
        The Free plan is free. Paid plans are billed in advance, monthly or yearly, by Stripe, and renew until cancelled. You can cancel at any time from Settings:
        the plan stays active until the end of the period you paid for, and we do not refund partial periods unless the law requires it. Prices can change; we will
        tell you at least 30 days before a change applies to you. If a payment fails, the workspace moves to the Free plan after a grace period. Your data stays, but
        adding more than the Free plan allows is blocked.
      </p>

      <h2>Your data</h2>
      <p>
        Your data stays yours. You give us permission to store and process it only to provide the service, as described in the{' '}
        <a href="/privacy">Privacy Policy</a>. You can export or delete it at any time.
      </p>

      <h2>Availability and changes</h2>
      <p>
        We work to keep Orbitry available and accurate, but it is provided &quot;as is&quot;: numbers come from third-party tools and can be late, revised or wrong, and
        features can change. We will give notice before removing a feature you pay for.
      </p>

      <h2>Liability</h2>
      <p>
        To the extent the law allows, Orbitry is not liable for indirect or consequential losses, such as lost profits or ad spend, and our total liability is
        limited to what you paid us in the 12 months before the claim. Nothing here limits liability that cannot be limited by law.
      </p>

      <h2>Ending</h2>
      <p>
        You can close your account at any time by writing to hello@orbitry.co. We can suspend or close accounts that break these terms, with notice where possible. After closing, we delete your
        data as described in the Privacy Policy.
      </p>

      <h2>Changes to these terms</h2>
      <p>We will tell you about material changes at least 30 days before they apply. Continuing to use Orbitry after that means you accept them.</p>

      <h2>Contact</h2>
      <p>
        <a href="mailto:hello@orbitry.co">hello@orbitry.co</a>
      </p>
    </LegalPage>
  );
}
