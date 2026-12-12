import { StatusPage } from '@/components/StatusPage';

export default function NotFound() {
  return <StatusPage code="404" title="This page drifted out of orbit" body="The link may be old, or the app or post it pointed to was deleted." />;
}
