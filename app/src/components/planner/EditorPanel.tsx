import {
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export type EditorMotion = { closing: boolean; dismiss: () => void; toggle: () => void };

export function EditorPanel({
  ref,
  onClosed,
  children,
}: {
  ref: Ref<EditorMotion>;
  onClosed: () => void;
  children: (closing: boolean) => ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  useImperativeHandle(
    ref,
    () => ({
      closing,
      dismiss: () => setClosing(true),
      toggle: () => setClosing((value) => !value),
    }),
    [closing],
  );

  // The draft stays mounted until the exit finishes. A new selection cancels the exit.
  useLayoutEffect(() => {
    if (!closing) return;
    const transitions = panel.current?.getAnimations();
    if (!transitions?.length) return onClosed();
    let current = true;
    void Promise.allSettled(transitions.map((transition) => transition.finished)).then(() => {
      if (current) onClosed();
    });
    return () => {
      current = false;
    };
  }, [closing, onClosed]);

  return (
    <div className="item-editor" ref={panel} inert={closing}>
      {children(closing)}
    </div>
  );
}
