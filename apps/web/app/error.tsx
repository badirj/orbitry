'use client';

import { useEffect } from 'react';
import { StatusPage } from '@/components/StatusPage';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <StatusPage
      code="Error"
      title="Something broke on this page"
      body={`Your data is safe. Try again, and if it keeps happening, send us this reference: ${error.digest ?? error.message.slice(0, 80)}`}
      action={<button onClick={reset}>Try again</button>}
    />
  );
}
