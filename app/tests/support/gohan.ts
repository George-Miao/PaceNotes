import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { json } from "node:stream/consumers";
import { listenLocal } from "./identity-provider";

type Author = { id: number; name: string };
type Review = {
  id: string;
  user: Author;
  body: string;
  verdict: string | null;
  created_at: number;
  photos: { url: string }[];
};
type Venue = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string;
  prefecture: string;
  area: string;
  genre: string;
  google_place_id: string | null;
  google_rating: number | null;
  google_count: number | null;
  tabelog_rating: number | null;
  tabelog_count: number | null;
  tabelog_url: string | null;
  created_by: number;
  verdict: string | null;
  reviews: Review[];
  want_by: number[];
};

// A loopback origin, not a substitute for the PaceNotes database or credential checks.
export async function startGohan(placeIds: string[] = []) {
  const aya = { id: 2001, name: "Aya" };
  const ren = { id: 2002, name: "Ren" };
  const token = `gohan_${randomBytes(24).toString("base64url")}`;
  const other = `gohan_${randomBytes(24).toString("base64url")}`;
  const users = new Map([
    [`Bearer ${token}`, aya],
    [`Bearer ${other}`, ren],
  ]);
  const state = {
    members: false,
    lists: 0,
    catalogReady: Promise.resolve(),
  };
  function place(
    id: string,
    name: string,
    google: string | null,
    lat: number,
    lng: number,
    verdict: string | null,
    genre: string,
    body: string,
  ): Venue {
    return {
      id,
      name,
      lat,
      lng,
      google_place_id: google,
      genre,
      address: "青森市",
      area: "青森",
      prefecture: "青森県",
      google_rating: 4.2,
      google_count: id === "ramen" ? null : 1284,
      tabelog_rating: 3.6,
      tabelog_count: id === "ramen" ? 0 : 97,
      tabelog_url: id === "cafe" ? "https://tabelog.com/aomori/A0201/A020101/02000001/" : null,
      verdict,
      created_by: aya.id,
      want_by: [aya.id],
      reviews: body
        ? [{ id: `r-${id}`, user: ren, body, verdict, photos: [], created_at: 1800000000 }]
        : [],
    };
  }
  const places = [
    place(
      "cafe",
      "港の喫茶店",
      placeIds[0] ?? "cafe",
      40.828,
      140.735,
      "must",
      "カフェ",
      "窓際の席から港が見えます。りんごのタルトがおすすめです。",
    ),
    place(
      "soba",
      "手打ちそば 山路",
      placeIds[1] ?? "soba",
      40.824,
      140.739,
      "ok",
      "そば",
      "天ざるがおいしい。",
    ),
    place("ramen", "煮干し中華そば", null, 40.819, 140.747, null, "ラーメン", ""),
    place(
      "market",
      "朝市食堂",
      placeIds[2] ?? "market",
      40.825,
      140.733,
      "filler",
      "海鮮",
      "朝から営業しています。",
    ),
    place(
      "tea",
      "茶房 風",
      placeIds[3] ?? "tea",
      39.701,
      141.148,
      "bad",
      "カフェ",
      "週末は行列が長いです。",
    ),
  ];
  const comments = [
    ["Yuki", "must", "雪の日に立ち寄りました。窓の外は真っ白で、温かいお茶が嬉しかったです。"],
    ["林可", "ok", "十一点半到店，还有靠窗的座位。吃完出来已经有人排队，赶车的话建议早点来。"],
    ["Sora", "must", "一人でも入りやすいです。カウンターから調理の様子が見えました。"],
    ["Mai", "filler", "週末のお昼はかなり混みます。先に名前を書いて、近くを少し散歩しました。"],
    ["Jun", "ok", "座位间距挺宽，带着行李也坐得下。店员还帮忙查了回程的巴士时刻。"],
    ["Akira", "must", "旅の最後にもう一度来ました。季節のおすすめが前回と変わっていて大満足。"],
    [
      "Chloe",
      "ok",
      "We arrived just before noon. The window seats filled up first, but there was still room at the counter.",
    ],
    ["美咲", "must", "帰りのバスまでゆっくり過ごせました。次は家族と来たいです。"],
  ] as const;
  for (const venue of places) {
    if (!venue.reviews.length) continue;
    for (const [index, [name, verdict, body]] of comments.entries()) {
      venue.reviews.push({
        id: `r-${venue.id}-${index}`,
        user: { id: 3000 + index, name },
        body,
        verdict,
        created_at: 1800000000 - (index + 1) * 86400,
        photos: [],
      });
    }
  }
  const photo = `/photos/${ren.id}/cafe.png`;
  places[0]?.reviews[0]?.photos.push({ url: photo });
  const server = createServer(async (req, res) => {
    const path = req.url ?? "";
    const user = users.get(req.headers.authorization ?? "");
    const send = (data: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(data));
    };
    if (path === "/api/me")
      return send({
        user: user ?? null,
        access: user ? { status: "ok", admin: false } : null,
        canView: !!user || !state.members,
        viewMode: state.members ? "members" : "public",
      });
    if (path === "/settings" || path.startsWith("/auth/login")) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        `<h1>Local Gohan fixture</h1><p>Aya</p><code>${token}</code><p>Ren</p><code>${other}</code>`,
      );
      return;
    }
    if (!user && (state.members || req.method !== "GET")) return send({}, 401);
    if (path === photo && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      );
      return;
    }
    const detail = (p: Venue) => ({ ...p, review_count: p.reviews.length });
    if (path === "/api/places" && req.method === "GET") {
      state.lists++;
      await state.catalogReady;
      return send({
        places: places.map((p) => {
          const { reviews: _, ...summary } = detail(p);
          return summary;
        }),
      });
    }
    if (path === "/api/places" && user && req.method === "POST") {
      const input = (await json(req)) as Venue;
      const existing = places.find((p) => p.google_place_id === input.google_place_id);
      if (existing) return send({ place: detail(existing), created: false });
      const venue = place(
        randomUUID(),
        input.name,
        input.google_place_id,
        input.lat,
        input.lng,
        null,
        input.genre ?? "",
        "",
      );
      venue.created_by = user.id;
      venue.want_by = [];
      places.push(venue);
      return send({ place: detail(venue), created: true }, 201);
    }
    const [, , , id, action] = path.split("/");
    const venue = places.find((p) => p.id === id);
    if (!venue) return send({}, 404);
    if (user && action === "want") {
      venue.want_by = venue.want_by.filter((id) => id !== user.id);
      if (req.method === "PUT") venue.want_by.push(user.id);
    }
    if (action && action !== "want") return send({}, 404);
    if (user && req.method === "PATCH") {
      if (venue.created_by !== user.id) return send({}, 403);
      const patch = (await json(req)) as { google_place_id: string };
      if (places.some((p) => p.google_place_id === patch.google_place_id)) return send({}, 409);
      venue.google_place_id = patch.google_place_id;
    }
    send(detail(venue));
  });
  const origin = await listenLocal(server);
  return {
    origin,
    token,
    other,
    state,
    places,
    async close() {
      server.closeAllConnections();
      await server[Symbol.asyncDispose]();
    },
  };
}
