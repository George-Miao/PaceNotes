import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { TripmateFields } from "~/components/tripmates/Fields";
import { FieldError } from "~/components/ui/FieldError";
import { useTripText } from "~/features/trip/language";
import { ana, longName } from "./fixtures";

function Fields({ scenario }: { scenario: string }) {
  const text = useTripText();
  const initial = scenario === "Long name" ? longName : ana;
  const [name, setName] = useState(
    scenario === "Empty" || scenario === "Invalid" ? "" : initial.name,
  );
  const [color, setColor] = useState(initial.color);
  const [touched, setTouched] = useState(scenario === "Invalid");
  const invalid = touched && !name.trim();
  return (
    <>
      <TripmateFields
        name={name}
        color={color}
        nameLabel={text("expenseName")}
        colorLabel={text("expenseColor")}
        placeholder={text("tripmateJoinName")}
        required
        maxLength={100}
        aria-invalid={invalid}
        onNameChange={setName}
        onColorChange={setColor}
        onBlur={() => setTouched(true)}
      />
      {invalid ? <FieldError>{text("expenseEnterName")}</FieldError> : null}
    </>
  );
}

export default {
  title: "Components/Tripmates/Tripmate fields",
  render: Fields,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Empty", "Invalid", "Long name"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Tripmate fields" };
