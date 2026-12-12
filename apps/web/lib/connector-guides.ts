/**
 * Step-by-step setup for each connector, shown next to its form. Written for someone doing it
 * for the first time: where to click, which role to pick, what to paste where.
 */
export interface Guide {
  /** What you get once it is connected. */
  gives: string[];
  minutes: number;
  steps: string[];
  /** Extra caveat shown in a callout. */
  note?: string;
}

export const GUIDES: Record<string, Guide> = {
  revenuecat: {
    gives: ['MRR and active subscriptions, refreshed every sync', 'Revenue, trials, conversions, renewals and refunds as they happen (webhook)'],
    minutes: 5,
    steps: [
      'In RevenueCat open Project settings > API keys and create a new secret key (API v2). Read-only access to charts and metrics is enough: Orbitry only reads the metrics overview.',
      'Copy the project id from the URL or Project settings; it starts with "proj".',
      'Paste both below and connect. Orbitry checks the key right away.',
      'For live revenue: in RevenueCat open Integrations > Webhooks, add the webhook URL Orbitry shows on the connection card, and set an Authorization header value. Paste the same value in "Webhook secret".',
    ],
    note: 'RevenueCat sends events to a public URL. On your own computer (localhost) it cannot reach Orbitry: deploy Orbitry or use a tunnel such as cloudflared and set ORBITRY_PUBLIC_URL. Webhooks also start from the day you add them, so revenue history before that comes from the MRR snapshot only.',
  },
  'app-store-connect': {
    gives: ['Daily first-time downloads and re-downloads per country', 'Customer reviews, with replies from the Reviews page'],
    minutes: 8,
    steps: [
      'In App Store Connect open Users and Access > Integrations > App Store Connect API and create a Team key. The "Sales and Reports" role is enough for numbers; "Customer Support" lets Orbitry read and answer reviews.',
      'Download the .p8 key file (Apple lets you download it once) and paste its contents as the private key.',
      'Copy the Issuer ID shown above the key list and the Key ID of your key.',
      'Find the vendor number in Payments and Financial Reports (top left), and the app\'s Apple ID in App Information.',
    ],
    note: 'Apple publishes sales reports once a day, about a day late, so yesterday\'s numbers show up the next morning. Store revenue (proceeds) is not imported yet: connect RevenueCat for revenue.',
  },
  'google-play': {
    gives: ['Daily installs and uninstalls per country from Play Console reports', 'Reviews from the last week, with replies'],
    minutes: 10,
    steps: [
      'In Google Cloud create a service account (any project) and add a JSON key. Turn on the "Google Play Android Developer API" for that project.',
      'In Play Console open Users and permissions > Invite new user, enter the service account email and grant "View app information and download bulk reports" and "Reply to reviews".',
      'Copy the bucket id from Play Console > Download reports > Statistics > "Copy Cloud Storage URI" (pubsite_prod_...).',
      'Paste the whole JSON key below.',
    ],
    note: 'New service accounts can take up to a day before Play Console reports are visible to them.',
  },
  'apple-ads': {
    gives: ['Spend, taps, installs and CPA per campaign', 'Pause campaigns and change budgets, with your approval'],
    minutes: 10,
    steps: [
      'Create a private key on your computer: openssl ecparam -genkey -name prime256v1 -noout -out private-key.pem, then openssl ec -in private-key.pem -pubout -out public-key.pem.',
      'In Apple Ads open Account Settings > API, upload public-key.pem and note the client id, team id and key id it shows.',
      'Paste the contents of private-key.pem below, with the ad account id (Account Settings, formerly orgId).',
    ],
  },
  'meta-ads': {
    gives: ['Spend, impressions, clicks, installs per campaign and ad', 'Pause, resume and budget changes, with your approval'],
    minutes: 10,
    steps: [
      'In Meta Business Settings open Users > System users, add one, and assign it your ad account with "Manage campaigns" (or "View performance" for read only).',
      'Generate a token for the system user with the ads_read scope (ads_management to make changes). It does not expire.',
      'Copy the ad account id from Ads Manager (act_123...). Add your app secret to sign every call (recommended).',
    ],
  },
  'google-ads': {
    gives: ['Spend, clicks, conversions per campaign', 'Pause and budget changes, with your approval'],
    minutes: 15,
    steps: [
      'Apply for a developer token in your Google Ads manager account (API Center). Test accounts work right away; production needs approval.',
      'In Google Cloud create an OAuth client (Desktop app) and use it to get a refresh token with the adwords scope, for example with Google\'s OAuth Playground.',
      'Enter the customer id (10 digits, no dashes) and, if you go through a manager account, its id as the login customer.',
    ],
  },
  'tiktok-ads': {
    gives: ['Spend, impressions, clicks and installs per campaign', 'Pause and budget changes, with your approval'],
    minutes: 10,
    steps: [
      'Create a developer app at business-api.tiktok.com and request access to your advertiser account.',
      'Authorize it for the ad account and copy the long-term access token.',
      'Copy the advertiser id from TikTok Ads Manager (top right, under the account name).',
    ],
  },
  appsflyer: {
    gives: ['Attributed installs and in-app events per media source and campaign'],
    minutes: 3,
    steps: ['In AppsFlyer open Security center > API tokens and copy the V2 token.', 'Enter your app id as AppsFlyer shows it (id123456789 for iOS, the package name for Android).'],
  },
  adjust: {
    gives: ['Attributed installs, sessions and revenue per network and campaign'],
    minutes: 3,
    steps: ['In Adjust open Account settings > My profile and copy the API token.', 'Copy the app token from the app\'s settings in the Adjust dashboard.'],
  },
  ga4: {
    gives: ['Active users, sessions and conversions from Google Analytics 4'],
    minutes: 6,
    steps: [
      'Create a service account in Google Cloud with a JSON key and turn on the "Google Analytics Data API".',
      'In GA4 open Admin > Property access management and add the service account email as a Viewer.',
      'Copy the numeric property id from Admin > Property details.',
    ],
  },
  posthog: {
    gives: ['Active users and custom events from PostHog'],
    minutes: 3,
    steps: ['In PostHog open your settings > Personal API keys and create one with project:read and query:read.', 'Copy the project id from Project settings and pick your region (US or EU).'],
  },
  amplitude: {
    gives: ['Active users and new users from Amplitude'],
    minutes: 3,
    steps: ['In Amplitude open Organization settings > Projects > your project and copy the API key and secret key.'],
  },
  instagram: {
    gives: ['Publish posts and reels', 'Post insights and the comment inbox'],
    minutes: 10,
    steps: [
      'The Instagram account must be a professional account linked to a Facebook Page.',
      'Create a Meta app with Facebook Login for Business and generate a long-lived token with instagram_basic and instagram_content_publish (add instagram_manage_insights and instagram_manage_comments for stats and inbox).',
      'Copy the Instagram user id linked to the Page.',
    ],
  },
  youtube: {
    gives: ['Upload Shorts and videos', 'View stats and the comment inbox'],
    minutes: 12,
    steps: [
      'In Google Cloud enable "YouTube Data API v3" and create an OAuth client.',
      'Sign in as the channel owner and get a refresh token with the youtube.upload and youtube.force-ssl scopes.',
    ],
  },
  'tiktok-content': {
    gives: ['Post videos to TikTok and read their stats'],
    minutes: 15,
    steps: ['Create an app at developers.tiktok.com with the Content Posting API product.', 'Authorize the creator account and copy the refresh token (video.upload, video.publish, video.list).'],
    note: 'Until TikTok audits your app, posts can only go out as private (SELF_ONLY).',
  },
  'meta-ad-library': {
    gives: ['Competitors\' running ads on Facebook and Instagram'],
    minutes: 5,
    steps: ['Confirm your identity at facebook.com/ads/library/api.', 'Create a Meta app and generate a user access token; paste it below.'],
  },
  'tiktok-ad-library': {
    gives: ['Competitors\' ads on TikTok in the EU'],
    minutes: 20,
    steps: ['Apply for the Commercial Content API at developers.tiktok.com (research access, reviewed by TikTok).', 'Once approved, paste the client key and secret.'],
  },
  postiz: {
    gives: ['Publish to every network your Postiz workspace has connected'],
    minutes: 3,
    steps: ['In Postiz open Settings > Developers / Public API and copy the API key.'],
  },
};

const WORDS: Record<string, string> = {
  api: 'API',
  id: 'ID',
  json: 'JSON',
  url: 'URL',
  oauth: 'OAuth',
  ios: 'iOS',
  usd: 'USD',
  fx: 'FX',
  ig: 'Instagram',
};
/** "serviceAccountJson" becomes "Service account JSON". */
export function fieldLabel(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_]+/).map((w) => w.toLowerCase());
  return words.map((w, i) => WORDS[w] ?? (i === 0 ? w[0]!.toUpperCase() + w.slice(1) : w)).join(' ');
}
