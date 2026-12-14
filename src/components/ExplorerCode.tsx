import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { codeGroups } from "../shared/explorerCode";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./explorer.css";

/**
 * The explorer code, as a panel.
 *
 * Two halves: the code this record answers to, and a box to type somebody
 * else's - which is to say, your own, from the browser you were using last
 * time. The panel is the only place either happens.
 *
 * It is blunt about the bargain. Nothing is asked of a player to mine here -
 * no name, no address, no password - and this is what that costs: a code
 * that is lost is a record that is lost, and the panel says so next to the
 * code rather than in small print somewhere else.
 *
 * The code is shown **once**, because the server keeps only a hash of it and
 * genuinely cannot show it again. The panel holds the plain code for as long
 * as it is open and forgets it when it closes.
 */
export function ExplorerCode({ named, holds, lang, onIssue, onRestore, onClose }: {
  /** Whether the record already has a code. The code itself is never sent. */
  named: boolean;
  /** What this browser would be leaving behind, for the question it asks. */
  holds: { rocks: number; kinds: number; samples: number };
  lang: Lang;
  /**
   * Asks for a code, or for a new one in place of the old.
   *
   * `null` is the server not answering. A record that already has a code
   * answers with `has` and no code, which is not a failure: it is the
   * register refusing to orphan the code somebody wrote down.
   */
  onIssue: (rotate: boolean) => Promise<{ code: string | null; has: boolean } | null>;
  /** Points this browser at the record a code names. */
  onRestore: (code: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const text = miningTexts(lang);
  /** The plain code, for as long as this panel is open. */
  const [code, setCode] = useState<string | null>(null);
  const [has, setHas] = useState(named);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState<"again" | "restore" | null>(null);
  const [typed, setTyped] = useState("");
  const [said, setSaid] = useState<"failed" | "offline" | "restored" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  async function issue(rotate: boolean) {
    setBusy(true); setAsking(null); setCopied(false);
    const given = await onIssue(rotate);
    setBusy(false);
    if (given === null) { setSaid("offline"); return; }
    setSaid(null); setHas(given.has);
    if (given.code !== null) setCode(given.code);
  }

  async function restore() {
    setBusy(true); setAsking(null);
    const ok = await onRestore(typed);
    setBusy(false);
    if (!ok) { setSaid("failed"); return; }
    setTyped(""); setCode(null); setHas(true); setSaid("restored");
  }

  function copy() {
    if (!code) return;
    void navigator.clipboard?.writeText(codeGroups(code)).then(() => setCopied(true), () => setCopied(false));
  }

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={sheet} className="mineral-inventory explorer-code drag-scroll" role="dialog" aria-modal="true"
      aria-labelledby="explorer-title">
      <header className="inventory-heading">
        <div>
          <p className="inventory-eyebrow">{text.explorer.eyebrow}</p>
          <h2 id="explorer-title">{text.explorer.title}</h2>
        </div>
        <button ref={close} onClick={onClose} aria-label={text.explorer.close}><CloseIcon /></button>
      </header>

      <p className="explorer-note">{text.explorer.about}</p>
      <div className="explorer-holds">{text.explorer.holds(holds.rocks, holds.kinds, holds.samples)}</div>

      <h3 className="explorer-heading">{text.explorer.yours}</h3>
      {code
        ? <>
          {/* Spelled out for a screen reader a letter at a time: read as a
              word, sixteen of these are noise. */}
          <p className="explorer-value" aria-label={codeGroups(code).split("").join(" ")}>{codeGroups(code)}</p>
          <p className="explorer-warning">{text.explorer.warning}</p>
          <p className="explorer-note">{text.explorer.issued}</p>
          <div className="explorer-actions">
            <button onClick={copy}>{copied ? text.explorer.copied : text.explorer.copy}</button>
          </div>
        </>
        : <>
          <p className="explorer-note">{has ? text.explorer.againNote : text.explorer.none}</p>
          <div className="explorer-actions">
            {!has && <button className="is-main" disabled={busy} onClick={() => void issue(false)}>
              {text.explorer.issue}</button>}
            {has && asking !== "again" && <button disabled={busy} onClick={() => setAsking("again")}>
              {text.explorer.again}</button>}
          </div>
        </>}
      {asking === "again" && <>
        <p className="explorer-warning">{text.explorer.againAsk}</p>
        <div className="explorer-actions">
          <button className="is-main" disabled={busy} onClick={() => void issue(true)}>{text.explorer.again}</button>
          <button disabled={busy} onClick={() => setAsking(null)}>{text.explorer.restoreNo}</button>
        </div>
      </>}

      <h3 className="explorer-heading">{text.explorer.restore}</h3>
      <p className="explorer-note">{text.explorer.restoreNote}</p>
      <div className="explorer-field">
        <input value={typed} onChange={event => { setTyped(event.target.value); setSaid(null); }}
          aria-label={text.explorer.restoreLabel} placeholder="XXXX-XXXX-XXXX-XXXX"
          autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" />
        <button disabled={busy || typed.trim().length === 0} onClick={() => setAsking("restore")}>
          {text.explorer.restoreAction}</button>
      </div>
      {asking === "restore" && <>
        <p className="explorer-warning">{text.explorer.restoreAsk(holds.rocks, holds.kinds, holds.samples)}</p>
        <div className="explorer-actions">
          <button className="is-main" disabled={busy} onClick={() => void restore()}>{text.explorer.restoreYes}</button>
          <button disabled={busy} onClick={() => setAsking(null)}>{text.explorer.restoreNo}</button>
        </div>
      </>}
      {said && <p className={`explorer-said${said === "restored" ? " is-done" : " is-wrong"}`} role="status">
        {said === "restored" ? text.explorer.restored
          : said === "failed" ? text.explorer.failed : text.explorer.offline}
      </p>}
    </section>
  </div>;
}
