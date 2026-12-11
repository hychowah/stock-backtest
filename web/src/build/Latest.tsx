import type { ScreenReply } from "../api/ScreenReply.ts";
import type { StrategyFile } from "../api/StrategyFile.ts";
import { Download } from "../common/Download.tsx";
import { ScrollTable } from "../common/ScrollTable.tsx";
import { HoldingDetails } from "../common/HoldingDetails.tsx";
import { rankingOf, type RunSettings, trailOf } from "../describe.ts";
import { count, format } from "../format.ts";

/** A latest screen: the strategy sent and the server's reply. */
export type Screen = { strategy: StrategyFile; reply: ScreenReply };

/** The settings of a screen that its step trails read. */
function screenSettings(screen: Screen): RunSettings {
  const { reply } = screen;
  return {
    market: reply.market,
    schedule: { start: reply.day, end: reply.day },
    strategy: screen.strategy,
    steps: reply.description.sleeves.map((sleeve) => sleeve.steps),
  };
}

/** The latest picks: the screened session, the count and the picks' medians,
 *  the CSV download, and one row per pick with the value it was ranked on
 *  (written as the result page's holdings write it). Recorded fields and the
 *  step trail open in a detail panel. `stale` marks picks that do not match
 *  the current settings. */
export function Latest({ screen, stale, hidden }: { screen: Screen | null; stale: boolean; hidden: boolean }) {
  const reply = screen?.reply;
  const settings = screen && screenSettings(screen);
  const rank = settings && rankingOf(settings);
  const heads = ["Rank", "Symbol", "Company", rank?.heading ?? "Ranking value", "Sector", "Market cap", "Details"];
  return (
    <section id="latest-view" className="panel" hidden={hidden} data-results-stale={String(stale)}>
      <div className="toolbar">
        <h2>
          Stock picks · <span id="latest-date">{reply?.day ?? "—"}</span>
        </h2>
        <div className="latest-facts">
          <span>
            Selected stocks<strong id="latest-count">{reply ? count(reply.picks.length) : "—"}</strong>
          </span>
          <span>
            Median market cap<strong id="latest-median-cap">{format(reply?.median_market_cap, "usd_million")}</strong>
          </span>
          <span>
            Median EBITDA yield<strong id="latest-median-yield">{format(reply?.median_ebitda_yield, "percent")}</strong>
          </span>
        </div>
        {reply && (
          <Download id="download-latest" file={`latest-picks-${reply.day}.csv`} rows={() => reply.picks.map(({ steps: _steps, ...pick }) => pick)}>
            Download latest picks ↓
          </Download>
        )}
      </div>
      <p className="hint">A saved-data screen at this session’s cached prices, not a live quote feed. Price and listing coverage limit which stocks can be picked.</p>
      <ScrollTable kind="latest-table">
        <table className="stock-table">
          <thead>
            <tr>
              {heads.map((head) => (
                <th key={head}>{head}</th>
              ))}
            </tr>
          </thead>
          <tbody id="latest-body">
            {reply && settings && rank && reply.picks.length ? (
              reply.picks.map((pick) => (
                <tr key={pick.symbol}>
                  <td>{pick.rank}</td>
                  <td>{pick.symbol}<small className="holding-company phone-company">{pick.name}</small></td>
                  <td>{pick.name}</td>
                  {/* The trail starts with the first sleeve that picked the stock. */}
                  <td>{format(pick.ranking_value, rank.display(pick.steps[0]?.sleeve ?? 1))}</td>
                  <td>{pick.sector || "Unknown"}</td>
                  <td>{format(pick.market_cap, "usd_million")}</td>
                  <td>
                    <HoldingDetails symbol={pick.symbol} name={pick.name} sector={pick.sector}
                      trails={trailOf(settings, pick, pick.steps)}
                      fields={[
                        ["Exchange", pick.exchange],
                        ["Adj. price (USD)", format(pick.price, "number")],
                        ["Market cap", format(pick.market_cap, "usd_million")],
                        ["Enterprise value", format(pick.enterprise_value, "usd_million")],
                        ["EBITDA/EV", format(pick.ebitda_yield, "percent")],
                        ["EV/EBITDA", format(pick.ev_ebitda, "multiple")],
                        ["Fiscal year-end", pick.fiscal],
                        ["Available from (assumed)", pick.known],
                        ["Price date", pick.price_date],
                      ]}/>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={heads.length}>{reply ? "No stocks match these latest-date filters." : "No latest picks yet."}</td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollTable>
      <details className="how-it-works">
        <summary>How this works</summary>
        <p className="hint">
          Re-ranked using prices on this exact session and available annual financials, with the selected market’s reporting policy and an 800-day report-age limit. US uses 90 days; HK/Japan
          use verified publication dates where available, otherwise four/three calendar months. Stocks without a price on this date, including old trading stops, are excluded.
        </p>
        <p className="hint">
          Market cap and EV are estimates at the displayed date using dividend-adjusted prices and report net debt. “Available from” follows the market’s publication-date or fallback policy. FMP coverage, later statement revisions and corporate-action data can limit
          accuracy. No holding return or contribution exists yet for these picks.
        </p>
      </details>
    </section>
  );
}
