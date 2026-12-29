import type { KeyboardEvent, FormEvent } from "react";

// Enter in an evidence field must not activate the first decision button.
// Leave Enter on a focused button and line breaks in notes available.
export function requireExplicitAction(event: KeyboardEvent<HTMLElement>) {
  if (event.key === "Enter" && event.target instanceof HTMLInputElement)
    event.preventDefault();
}

export function resetVerification(e: FormEvent<HTMLFormElement>) {
  const verification = e.currentTarget.querySelector<HTMLInputElement>('input[type="checkbox"][required]');
  if (verification && e.target !== verification) verification.checked = false;
}
