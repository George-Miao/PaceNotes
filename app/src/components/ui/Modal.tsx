import { type ComponentProps, lazy, Suspense } from "react";

const ModalDialog = lazy(() => import("./ModalDialog"));

export function Modal(props: ComponentProps<typeof ModalDialog>) {
  return (
    <Suspense fallback={null}>
      <ModalDialog {...props} />
    </Suspense>
  );
}
