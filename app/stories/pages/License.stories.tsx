import type { Meta } from "@storybook/react-vite";
import { LicensePage } from "~/components/pages/StaticPage";
import { UiLanguageProvider } from "~/features/trip/language";
import { tripLanguageSchema, tripLanguages } from "~/features/trip/model";

export default {
  title: "Views/License",
  args: { scenario: "en" },
  argTypes: { scenario: { control: "select", options: [...tripLanguages] } },
  render: ({ scenario }) => (
    <UiLanguageProvider language={tripLanguageSchema.parse(scenario)}>
      <LicensePage />
    </UiLanguageProvider>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "License" };
