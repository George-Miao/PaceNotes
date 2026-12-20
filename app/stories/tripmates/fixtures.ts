import { tripmateColor } from "~/components/tripmates/FriendName";
import type { Friend } from "~/features/expense/model";

function tripmate(index: number, name: string, archived = false): Friend {
  return {
    id: `cb65cf48-346b-447b-8516-12367ffbd89${index}`,
    name,
    color: tripmateColor(index),
    archived,
  };
}

export const ana = tripmate(0, "Ana Torres");
export const luca = tripmate(1, "Luca");
export const mei = tripmate(2, "Mei Lin");
export const noah = tripmate(3, "Noah");
export const jules = tripmate(4, "Jules", true);
export const longName = tripmate(5, "Alexandra Fernández de la Vega");
export const activeFriends = [ana, luca, mei, noah];
export const friends = [...activeFriends, jules];
