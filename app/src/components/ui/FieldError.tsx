import type { ReactNode } from "react";

export function FieldError({
  children,
  inline = false,
}: {
  children: ReactNode;
  inline?: boolean;
}) {
  const Message = inline ? "span" : "p";
  return (
    <Message role="alert" className="field-error">
      {children}
    </Message>
  );
}
