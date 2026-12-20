import type { GrantEntry } from "~/features/auth/grants.server";
import type { GohanAccount } from "~/features/gohan/connection.server";

export const application = {
  id: "94261ee2-4a2c-4c5f-ae9b-4f17a2d53606",
  name: "Railway calendar sync",
  redirect_uri: "https://calendar.example.org/oauth/return",
  active: true,
  expiresAt: Date.parse("2027-05-23T12:00:00Z"),
} satisfies GrantEntry;

export const desktop = {
  id: "f9b966cb-e194-44fa-8b28-ac6c53320e23",
  name: "Travel laptop",
  redirect_uri: null,
  active: true,
  expiresAt: Date.parse("2027-07-04T09:45:00Z"),
} satisfies GrantEntry;

export const grants = [desktop, application];

export const connected: GohanAccount = {
  id: "2f705fd3-4210-4491-b8bf-f4c9bab328a3",
  user: { id: 203, name: "Emi Watanabe" },
  error: null,
};
