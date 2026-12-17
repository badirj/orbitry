import { redirect } from 'next/navigation';

/** /settings has no page of its own: open the first settings page instead of a 404. */
export default function SettingsIndex() {
  redirect('/settings/account');
}
