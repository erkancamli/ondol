import { t } from "../lib/i18n";
import { useMemo, useState } from "react";
import { useData } from "../lib/data";
import { useWatchlist } from "../lib/prefs";
import { href } from "../lib/router";
import { Empty } from "../ui";
import { MarketTable } from "./Explore";

export default function Watchlist() {
  const { markets, byToken, ready } = useData();
  const { list } = useWatchlist();
  const [sort, setSort] = useState<Parameters<typeof MarketTable>[0]["sort"]>(null);
  const items = useMemo(() => {
    const xs = list.map((t) => byToken.get(t)).filter((m): m is NonNullable<typeof m> => !!m);
    return sort ? [...xs].sort((a, b) => ((a[sort.k] ?? -Infinity) as number) > ((b[sort.k] ?? -Infinity) as number) ? sort.dir : -sort.dir) : xs;
  }, [list, byToken, sort, markets]);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t("Watchlist")}</h1>
          <p>{t("Tokens you starred. The list stays in this browser; nothing is sent anywhere.")}</p>
        </div>
      </div>
      {!ready ? <div className="card skeleton" /> : items.length === 0 ? (
        <Empty title={t("Your watchlist is empty")} action={<a className="btn btn-primary" href={href.explore}>{t("Explore tokens")}</a>}>
          {t("Tap the star on any token to keep an eye on it here.")}</Empty>
      ) : <MarketTable list={items} sort={sort} setSort={setSort} />}
    </div>
  );
}
