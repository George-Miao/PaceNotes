import {
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export type EditorPosition = {
  id: string;
  dayId: string | null;
  boundary: "start" | "end" | null;
};

export type EditorMotion = { closing: boolean; dismiss: () => void; toggle: () => void };

export function EditorPanel({
  ref,
  exit,
  finishExit,
  onClosed,
  children,
}: {
  ref: Ref<EditorMotion>;
  exit: EditorPosition | null;
  finishExit: (position: EditorPosition) => void;
  onClosed: () => void;
  children: (closing: boolean) => ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState(false);
  const closing = !!exit || dismissed;
  if (exit && dismissed) setDismissed(false);
  useImperativeHandle(
    exit ? null : ref,
    () => ({
      closing,
      dismiss: () => setDismissed(true),
      toggle: () => setDismissed((value) => !value),
    }),
    [closing],
  );

  // A switch hands off focus immediately. Finishing the old exit must never
  // dismiss the new selection, even when a second switch interrupts the first.
  useLayoutEffect(() => {
    if (!closing) return;
    const finish = () => (exit ? finishExit(exit) : onClosed());
    const transitions = panel.current?.getAnimations();
    if (!transitions?.length) return finish();
    let current = true;
    void Promise.allSettled(transitions.map((transition) => transition.finished)).then(() => {
      if (!current) return;
      current = false;
      finish();
    });
    return () => {
      // A remote deletion can unmount a row before its transition finishes.
      if (current && exit) finishExit(exit);
      current = false;
    };
  }, [closing, exit, finishExit, onClosed]);

  return (
    <div className="item-editor" ref={panel} inert={closing} aria-hidden={closing || undefined}>
      {children(closing)}
    </div>
  );
}
