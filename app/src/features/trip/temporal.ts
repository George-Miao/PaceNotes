import { getBasic } from "temporal-polyfill/fns/Calendar";
import * as PlainDate from "temporal-polyfill/fns/PlainDate";

export function addDateDays(date: string, days: number): string {
  return PlainDate.toString(PlainDate.addDays(PlainDate.fromString(date, getBasic), days));
}
