import { DatabaseSync } from "node:sqlite";
import type { DumpShow } from "./filter";

export function createCatalogFixture(path: string, shows: readonly DumpShow[]): void {
  const db = new DatabaseSync(path);
  db.exec(`
    create table podcasts (
      id integer primary key,
      url text,
      title text,
      language text,
      dead integer,
      episodeCount integer,
      newestItemPubdate integer,
      oldestItemPubdate integer,
      itunesId integer,
      itunesAuthor text,
      duplicateOf integer,
      category1 text,
      category2 text,
      category3 text,
      category4 text,
      category5 text,
      category6 text,
      category7 text,
      category8 text,
      category9 text,
      category10 text
    )
  `);
  const insert = db.prepare(
    `insert into podcasts (
      id, url, title, language, dead, episodeCount, newestItemPubdate, oldestItemPubdate,
      itunesId, itunesAuthor, duplicateOf,
      category1, category2, category3, category4, category5,
      category6, category7, category8, category9, category10
    ) values (${Array.from({ length: 21 }, () => "?").join(", ")})`
  );
  for (const show of shows) {
    const categories = Array.from({ length: 10 }, (_, index) => show.categories[index] ?? "");
    insert.run(
      show.id,
      show.feedUrl,
      show.title,
      show.language,
      show.dead,
      show.episodeCount,
      show.newestItemPubdate,
      show.oldestItemPubdate,
      show.itunesId,
      show.author,
      show.duplicateOf,
      ...categories
    );
  }
  db.close();
}
