import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { FieldError } from "~/components/ui/FieldError";

function Field({ scenario }: { scenario: string }) {
  const [value, update] = useState(["Empty", "Error"].includes(scenario) ? "" : "Kyoto in spring");
  const invalid = scenario === "Error" && !value.trim();
  return (
    <div className="field">
      <label htmlFor="trip-name">{scenario === "Multiline" ? "Notes" : "Trip title"}</label>
      {scenario === "Multiline" ? (
        <textarea
          id="trip-name"
          rows={4}
          defaultValue="Meet at the east entrance before the 09:30 train."
        />
      ) : (
        <input
          id="trip-name"
          value={value}
          placeholder="Name your trip"
          disabled={scenario === "Disabled"}
          onChange={(e) => update(e.target.value)}
          aria-invalid={invalid}
          aria-describedby={invalid ? "title-error" : undefined}
        />
      )}{" "}
      {invalid && (
        <FieldError>
          <span id="title-error">Enter a title.</span>
        </FieldError>
      )}
    </div>
  );
}
export default {
  title: "Components/Shared UI/Field",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Empty", "Error", "Disabled", "Multiline"],
    },
  },
  render: ({ scenario }) => <Field scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Field" };
