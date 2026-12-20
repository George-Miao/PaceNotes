import { createContext, type ReactNode, useContext, useLayoutEffect, useRef } from "react";
import { useTripText } from "~/features/trip/language";
import { formatMoney } from "./money";

const AmountContext = createContext({
  visible: true,
  formatAmount: formatMoney,
  formatHistoryAmount: formatMoney,
});

export function AmountVisibility({ visible, children }: { visible: boolean; children: ReactNode }) {
  const text = useTripText();
  const formatAmount = visible ? formatMoney : () => text("amountHidden");
  // Undo and redo can ask for confirmation long after the payment editor unmounts.
  const current = useRef(formatAmount);
  useLayoutEffect(() => {
    current.current = formatAmount;
  }, [formatAmount]);
  return (
    <AmountContext
      value={{
        visible,
        formatAmount,
        formatHistoryAmount: (amount, currency) => current.current(amount, currency),
      }}
    >
      {children}
    </AmountContext>
  );
}

export function useAmountVisibility() {
  return useContext(AmountContext);
}
