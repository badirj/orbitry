import { LegalPage } from '@/components/Marketing';

export const metadata = { title: 'Privacy Policy · Orbitry' };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="December 12, 2026">
      <p>
        This policy explains what the hosted Orbitry service at app.orbitry.co (&quot;Orbitry&quot;, &quot;we&quot;) collects, why, and what you can do about it. If you run
        Orbitry on your own server, we receive none of your data: that copy is yours, and you are responsible for it.
      </p>

      <h2>What we collect</h2>
      <table>
        <thead>
          <tr>
            <th>Data</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Account: name, email, password (stored only as a salted hash), or your Google account id and email if you sign in with Google</td>
            <td>To create your account and sign you in</td>
          </tr>
          <tr>
            <td>Workspace content: apps, goals, keywords, competitors, posts, rules and team members</td>
            <td>To provide the service</td>
          </tr>
          <tr>
            <td>Credentials for the tools you connect (API keys, tokens)</td>
            <td>To read your data from those tools and, when you allow it, act there. Encrypted at rest.</td>
          </tr>
          <tr>
            <td>Data read from connected tools: store downloads and reviews, ad performance, revenue events, analytics totals</td>
            <td>To show your numbers, insights and reports</td>
          </tr>
          <tr>
            <td>Billing: plan, Stripe customer and subscription ids. Card details go to Stripe and never reach us.</td>
            <td>To charge for paid plans</td>
          </tr>
          <tr>
            <td>Technical logs: IP address, request times and errors, kept for up to 30 days</td>
            <td>Security, abuse prevention and fixing problems</td>
          </tr>
        </tbody>
      </table>
      <p>
        Orbitry reads totals and events about your apps, not your end users&apos; identities. Revenue webhooks (for example from RevenueCat or Adapty) can contain
        anonymous app user ids; we store the event for deduplication and use only the amounts, product and country.
      </p>

      <h2>Cookies</h2>
      <p>We use one essential cookie to keep you signed in, and a short-lived one during Google sign-in. We do not use advertising or analytics cookies.</p>

      <h2>Who processes data for us</h2>
      <ul>
        <li>Railway: hosting and database.</li>
        <li>Stripe: payments for paid plans.</li>
        <li>Resend: account emails (password resets, invites).</li>
        <li>Google: sign-in, when you choose &quot;Continue with Google&quot;.</li>
        <li>Anthropic: only when you use AI features, the text you ask about is sent to generate an answer. It is not used to train models.</li>
      </ul>
      <p>We do not sell your data or share it for advertising.</p>

      <h2>Google user data</h2>
      <p>
        When you connect Google services (Google Play, Google Ads, AdMob, Google Analytics, YouTube) or sign in with Google, Orbitry&apos;s use and transfer of
        information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. We use that data only to
        show it to you and to perform the actions you ask for, never for advertising, and people at Orbitry do not read it except with your permission, for
        security, or where the law requires.
      </p>

      <h2>How long we keep data</h2>
      <p>
        We keep your data while your account exists. Deleting a connection deletes its credentials, and deleting an app deletes its data. To close your account,
        write to privacy@orbitry.co: we remove the rest within 30 days, except what we must keep for tax and accounting (invoices).
      </p>

      <h2>Your rights</h2>
      <p>
        You can see and change your data in the app, export it through the API, and delete it. You can also ask us for a copy, a correction or deletion, or object to
        a use, under the GDPR, the UK GDPR, KVKK and similar laws. Write to <a href="mailto:privacy@orbitry.co">privacy@orbitry.co</a>. You can also complain to your
        data protection authority.
      </p>

      <h2>Security</h2>
      <p>
        Traffic is encrypted with TLS, credentials are encrypted at rest, sessions can be revoked from your account settings, and changes that spend money pass
        through limits and approvals you set.
      </p>

      <h2>Children</h2>
      <p>Orbitry is a tool for businesses and is not meant for anyone under 16.</p>

      <h2>Changes</h2>
      <p>If we change this policy in a way that matters, we will tell you by email or in the app before it applies.</p>

      <h2>Contact</h2>
      <p>
        Questions about privacy: <a href="mailto:privacy@orbitry.co">privacy@orbitry.co</a>.
      </p>
    </LegalPage>
  );
}
