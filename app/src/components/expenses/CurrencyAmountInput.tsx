import type { ComponentProps, KeyboardEventHandler, ReactNode } from "react";
import { isMoneyInput } from "~/features/expense/money";
import { useAmountVisibility } from "~/features/expense/visibility";
import { useTripText } from "~/features/trip/language";
import styles from "./CurrencyAmountInput.module.css";
import { CurrencyDropdown } from "./CurrencyDropdown";

type AmountProps = Omit<ComponentProps<"input">, "value" | "type" | "inputMode" | "onChange"> & {
  currency: string;
  amount: string;
  onAmountChange: (amount: string) => void;
};

export function AmountInput({
  currency,
  amount,
  onAmountChange,
  disabled,
  placeholder,
  ...props
}: AmountProps) {
  const text = useTripText();
  const { visible } = useAmountVisibility();
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      value={visible ? amount : ""}
      disabled={disabled || !visible}
      placeholder={visible ? placeholder : text("amountHidden")}
      onChange={(event) => {
        const value = event.target.value;
        if (isMoneyInput(value, currency)) onAmountChange(value);
      }}
    />
  );
}

type Props = {
  currency: string;
  amount: string;
  currencyId: string;
  amountId: string;
  onCurrencyChange: (currency: string) => void;
  onAmountChange: (amount: string) => void;
  onAmountBlur?: () => void;
  onAmountKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  currencyDisabled?: boolean;
  amountDisabled?: boolean;
  required?: boolean;
  placeholder?: string;
  describedBy?: string;
  preview?: ReactNode;
  className?: string | undefined;
};

export function CurrencyAmountInput({
  currency,
  amount,
  currencyId,
  amountId,
  onCurrencyChange,
  onAmountChange,
  onAmountBlur,
  onAmountKeyDown,
  currencyDisabled = false,
  amountDisabled = false,
  required = false,
  placeholder = "0",
  describedBy,
  className,
  preview,
}: Props) {
  const text = useTripText();
  const { visible } = useAmountVisibility();
  return (
    <div className={`${styles.control} ${className ?? ""}`}>
      <CurrencyDropdown
        id={currencyId}
        className={styles.currency ?? ""}
        label={text("currency")}
        value={currency}
        onChange={onCurrencyChange}
        disabled={currencyDisabled || !visible}
        compact
        placeholder={text("currency")}
      />
      <AmountInput
        id={amountId}
        aria-label={text("amount")}
        currency={currency}
        amount={amount}
        disabled={amountDisabled}
        required={required}
        placeholder={placeholder}
        aria-describedby={describedBy}
        onAmountChange={onAmountChange}
        onBlur={onAmountBlur}
        onKeyDown={onAmountKeyDown}
      />
      {visible && preview ? (
        <span className={styles.preview} role="status">
          {preview}
        </span>
      ) : null}
    </div>
  );
}
