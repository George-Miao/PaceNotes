export type Feed = {
  catalog: string;
  id: string;
  url: string;
  filename: string;
  updateUrl?: string;
};

export type Downloaded = Feed & {
  sha256: string;
  agencies: string;
  period?: [string, string];
};

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export function japanDay(now = Date.now()) {
  return new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
}
