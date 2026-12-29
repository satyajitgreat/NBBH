import React, { useEffect, useState } from "react";

// Scope the form, any receipt preview and its requests to this opening.
// A later customer starts with a blank form even when a reply was delayed.
export function LookupPanel({
  title,
  children,
}: {
  title: string;
  children: (signal: AbortSignal) => React.ReactNode;
}) {
  const [session, start] = useState<AbortController>();
  useEffect(() => () => session?.abort(), [session]);
  return (
    <details
      className="box"
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        start(event.currentTarget.open ? new AbortController() : undefined);
      }}
    >
      <summary>{title}</summary>
      {session && children(session.signal)}
    </details>
  );
}
