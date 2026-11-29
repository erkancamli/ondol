import { CONFIG_REGISTRY, FACTORY, PROTOCOL_FEE_SHARE_BPS, WETH } from "../lib/constants";
import { FAUCETS } from "../lib/chain";
import { href } from "../lib/router";
import { Addr, ExtLink, Tiles } from "../ui";
import { useInstall } from "../lib/install";

export default function About() {
  const install = useInstall();
  return (
    <div className="page about">
      <h1>How Ondol works</h1>
      <p className="lede">An ondol is the heated stone floor of a Korean hanok, the warmth that sits under the giwa roof. Here it is the layer where new GIWA tokens start.</p>
      <p className="lede lede-2">
        Ondol is a launchpad and exchange for the GIWA Sepolia testnet. It does not run its own contracts: every token,
        curve and pool comes from Ammora's reviewed GIWA deployment, driven through the Ammora SDK straight from your browser.
      </p>

      <section className="life">
        <div className="life-step">
          <Tiles value={0} count={8} size="lg" />
          <h2>1. Launch</h2>
          <p>A creator signs one transaction. It registers an immutable Ammora Config for the token and creates the token with its bonding curve. There is no creation fee and no team allocation.</p>
        </div>
        <div className="life-step">
          <Tiles value={0.55} count={8} size="lg" />
          <h2>2. Trade on the curve</h2>
          <p>Buyers pay ETH and the curve sells tokens at a price set by a formula. Each buy lifts the price, each sell lowers it. You can always sell back to the curve.</p>
        </div>
        <div className="life-step">
          <Tiles value={1} count={8} size="lg" graduated />
          <h2>3. Graduate</h2>
          <p>When the ETH in the curve reaches its target, anyone can send the graduation step. The ETH and reserved tokens become an Ammora pool, and the starting liquidity is locked.</p>
        </div>
      </section>

      <section className="panel install-panel">
        <div>
          <h2>Keep Ondol on your phone</h2>
          <p>Install Ondol like an app: it opens full screen from your home screen and starts faster. On iPhone, open ondol.fun in Safari, tap Share, then Add to Home Screen.</p>
        </div>
        {install && <button type="button" className="btn btn-primary" onClick={() => void install()}>Install Ondol</button>}
      </section>

      <section className="faq">
        <h2>Questions</h2>
        <details open>
          <summary>Why does a buy sometimes take more than one step?</summary>
          <p>Ammora curves trade in WETH, the token form of ETH. If you do not hold enough WETH, Ondol first wraps the missing ETH, then asks your wallet to let the curve spend exactly that amount, then sends the buy. Ondol shows every step before you start, and asks for the exact amount only unless you change that in the trade settings.</p>
        </details>
        <details>
          <summary>What protects me from a bad price?</summary>
          <p>Ondol quotes the trade, then quotes it again right before you sign. If the price moved past your slippage limit, it stops and shows the new quote instead of sending. The contract also refuses to pay out less than the minimum you saw.</p>
        </details>
        <details>
          <summary>Who earns the trading fees?</summary>
          <p>Curve trades pay a 1% fee. Ammora keeps {PROTOCOL_FEE_SHARE_BPS / 100}% of it; the rest goes to the token's creator through the Ammora fee vault. Creators claim it from their portfolio.</p>
        </details>
        <details>
          <summary>Which tokens does Ondol list?</summary>
          <p>Every token made by Ammora's GIWA launch factory, including ones created on other sites. Ondol checks each curve and pool against Ammora's reviewed contract list before it trades it.</p>
        </details>
        <details>
          <summary>Where do I get test ETH?</summary>
          <p>From any GIWA Sepolia faucet: {FAUCETS.map((f, i) => <span key={f.url}>{i ? ", " : ""}<ExtLink href={f.url}>{f.name}</ExtLink></span>)}. Testnet ETH and every token on Ondol have no real value.</p>
        </details>
      </section>

      <section className="panel contracts">
        <h2>Contracts</h2>
        <dl className="details">
          <div><dt>Ammora launch factory</dt><dd><Addr a={FACTORY} /></dd></div>
          <div><dt>Ammora Config registry</dt><dd><Addr a={CONFIG_REGISTRY} /></dd></div>
          <div><dt>WETH</dt><dd><Addr a={WETH} /></dd></div>
          <div><dt>Ammora SDK</dt><dd><ExtLink href="https://www.npmjs.com/package/@ammora-protocol/sdk">@ammora-protocol/sdk 0.3.9</ExtLink></dd></div>
        </dl>
      </section>
      <div className="center pad"><a className="btn btn-primary btn-lg" href={href.create}>Create a token</a></div>
    </div>
  );
}
